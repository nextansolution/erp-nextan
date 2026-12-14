/**
 * Cora (Integração Direta): emissão, aviso de pagamento conferido na Cora,
 * "Conferir no banco", pagamento simulado da homologação e cadastro dos avisos.
 * A Cora é trocada por uma falsa que guarda as chamadas.
 */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';
process.env.ROTINAS_DESLIGADAS = 'true';
process.env.EMAIL_SIMULADO = 'true';

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { BancosRegistro } from '../src/bancos/bancos.registro';
import { ChamarCora, CoraProvedor } from '../src/bancos/cora.provedor';
import { rodarMigracoes } from '../src/db/migrate';

type Chamada = { metodo: string; url: string; cabecalhos: Record<string, string>; corpo?: any };

/** Cora de mentira: guarda os boletos e responde como a API v2. */
function coraFalsa() {
  const chamadas: Chamada[] = [];
  const boletos = new Map<string, any>();
  let tokens = 0;
  const chamar: ChamarCora = async (metodo, url, { cabecalhos = {}, corpo }) => {
    const c: Chamada = { metodo, url, cabecalhos, corpo: corpo && cabecalhos['Content-Type'] === 'application/json' ? JSON.parse(corpo) : corpo };
    chamadas.push(c);
    const caminho = new URL(url).pathname;
    if (caminho === '/token') return { status: 200, corpo: JSON.stringify({ access_token: `tok${++tokens}`, expires_in: 86400 }) };
    if (cabecalhos.Authorization !== `Bearer tok${tokens}`) return { status: 401, corpo: '' };
    if (metodo === 'POST' && caminho === '/v2/invoices') {
      const id = `inv_${boletos.size + 1}`;
      const b = {
        id,
        status: 'OPEN',
        total_amount: c.corpo.services[0].amount,
        total_paid: 0,
        payment_options: { bank_slip: { digitable: '40390000000000000000000000000000000000000000001', barcode: '4039'.padEnd(44, '0'), url: `https://cora/${id}.pdf` } },
        pix: { emv: `000201pix-${id}` },
      };
      boletos.set(id, b);
      return { status: 200, corpo: JSON.stringify(b) };
    }
    if (metodo === 'POST' && caminho === '/v2/invoices/pay') {
      const b = boletos.get(c.corpo.id);
      Object.assign(b, { status: 'PAID', total_paid: b.total_amount, occurrence_date: '2026-12-10' });
      return { status: 200, corpo: '{}' };
    }
    const m = caminho.match(/^\/v2\/invoices\/(inv_\d+)$/);
    if (m && metodo === 'GET') return { status: 200, corpo: JSON.stringify(boletos.get(m[1])) };
    if (m && metodo === 'DELETE') {
      boletos.get(m[1]).status = 'CANCELLED';
      return { status: 204, corpo: '' };
    }
    if (metodo === 'POST' && caminho === '/endpoints') return { status: 200, corpo: JSON.stringify({ id: 'end_1', ...c.corpo }) };
    return { status: 404, corpo: '' };
  };
  return { chamar, chamadas, boletos };
}

describe('Cora (Integração Direta)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let A: string;
  let conta: any;
  let cliente: string;
  const cora = coraFalsa();

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });
  const lancamento = async (id: string) => (await como(A).get('/lancamentos?tipo=RECEBER&porPagina=200')).body.dados.find((l: any) => l.id === id);
  const novoLancamento = async (valor: string) =>
    (await como(A).post('/lancamentos', { tipo: 'RECEBER', pessoaId: cliente, descricao: 'Mensalidade', valor, vencimento: '2026-12-31' })).body.parcelas?.[0]?.id ??
    (await como(A).get('/lancamentos?tipo=RECEBER&porPagina=200')).body.dados.at(-1).id;
  const aviso = (tipo: string, id: string, evento: string) =>
    http
      .post(`/api${conta.webhookCaminho.replace(/^\/api/, '')}`)
      .set('webhook-event-type', tipo)
      .set('webhook-resource-id', id)
      .set('webhook-event-id', evento)
      .set('user-agent', 'Cora-Webhook');

  beforeAll(async () => {
    const owner = new Pool({ connectionString: OWNER_URL });
    await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    await owner.end();
    await rodarMigracoes(OWNER_URL);
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    app.get(BancosRegistro).registrar('CORA', new CoraProvedor(cora.chamar));
    http = request(app.getHttpServer());
    const a = await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin', email: 'a@a.com', senha: 'senha-forte-123' } });
    A = a.body.token;
    conta = (
      await como(A).post('/contas-bancarias', {
        nome: 'Cora',
        provedor: 'CORA',
        multaPercentual: 2,
        jurosMesPercentual: 1,
        credenciais: { clientId: 'int-teste', certificado: 'CERT', chavePrivada: 'KEY' },
      })
    ).body;
    cliente = (
      await como(A).post('/pessoas', {
        tipoPessoa: 'PF',
        documento: '529.982.247-25',
        nome: 'Cliente Cora',
        email: 'cliente@exemplo.com',
        cep: '01001-000',
        logradouro: 'Praça da Sé',
        numero: '1',
        bairro: 'Sé',
        cidade: 'São Paulo',
        uf: 'SP',
      })
    ).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('emite o boleto na Cora com certificado, token e o id da cobrança como Idempotency-Key', async () => {
    const id = await novoLancamento('150,00');
    const r = await como(A).post(`/lancamentos/${id}/cobrar`, { enviarEmail: false });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('EMITIDA');
    expect(r.body.idExterno).toBe('inv_1');
    expect(r.body.pixCopiaCola).toBe('000201pix-inv_1');
    expect(r.body.urlPdf).toBe('https://cora/inv_1.pdf');

    const emissao = cora.chamadas.find((c) => c.url.endsWith('/v2/invoices'))!;
    expect(emissao.url.startsWith('https://matls-clients.api.stage.cora.com.br')).toBe(true);
    expect(emissao.cabecalhos['Idempotency-Key']).toBe(r.body.id);
    expect(emissao.corpo.services[0].amount).toBe(15000);
    expect(emissao.corpo.customer.document).toEqual({ identity: '52998224725', type: 'CPF' });
    expect(emissao.corpo.customer.address.zip_code).toBe('01001000');
    expect(emissao.corpo.payment_terms).toEqual({ due_date: '2026-12-31', fine: { rate: 2 }, interest: { rate: 1 } });
    expect(emissao.corpo.payment_forms).toEqual(['BANK_SLIP', 'PIX']);
  });

  it('recusa boleto abaixo de R$ 5,00 com mensagem clara', async () => {
    const id = await novoLancamento('3,00');
    const r = await como(A).post(`/lancamentos/${id}/cobrar`, { enviarEmail: false });
    expect(r.body.status).toBe('ERRO');
    expect(r.body.erro).toContain('R$ 5,00');
  });

  it('aviso falso (boleto ainda em aberto na Cora) não dá baixa', async () => {
    const r = await aviso('invoice.PAID', 'inv_1', 'evt_falso');
    expect(r.status).toBe(200);
    expect(r.body.ignorado).toBe(true);
    const l = (await como(A).get('/lancamentos?tipo=RECEBER&porPagina=200')).body.dados.find((x: any) => x.cobranca?.status === 'EMITIDA');
    expect(l.status).toBe('ABERTO');
  });

  it('simula o pagamento na homologação e o aviso da Cora dá a baixa com valor e data da Cora', async () => {
    const l = (await como(A).get('/lancamentos?tipo=RECEBER&porPagina=200')).body.dados.find((x: any) => x.cobranca?.status === 'EMITIDA');
    const s = await como(A).post(`/lancamentos/${l.id}/simular-pagamento`);
    expect(s.status).toBe(200);
    const r = await aviso('invoice.PAID', 'inv_1', 'evt_1');
    expect(r.body.resultado).toBe('baixa feita');
    const depois = await lancamento(l.id);
    expect(depois.status).toBe('PAGO');
    expect(depois.pagoEm).toBe('2026-12-10');
    expect(depois.cobranca.status).toBe('PAGA');
    // O mesmo aviso de novo não faz nada.
    expect((await aviso('invoice.PAID', 'inv_1', 'evt_1')).body.repetido).toBe(true);
  });

  it('"Conferir no banco" dá a baixa quando o aviso não chegou', async () => {
    const id = await novoLancamento('80,00');
    const c = (await como(A).post(`/lancamentos/${id}/cobrar`, { enviarEmail: false })).body;
    const antes = await como(A).post(`/lancamentos/${id}/conferir-banco`);
    expect(antes.body).toEqual({ situacao: 'EM_ABERTO', mudou: false });
    Object.assign(cora.boletos.get(c.idExterno), { status: 'PAID', total_paid: 8000, occurrence_date: '2026-12-11' });
    const r = await como(A).post(`/lancamentos/${id}/conferir-banco`);
    expect(r.body).toMatchObject({ situacao: 'PAGA', mudou: true, valorPago: '80.00' });
    expect((await lancamento(id)).status).toBe('PAGO');
  });

  it('renova o token quando a Cora responde 401', async () => {
    const id = await novoLancamento('60,00');
    const c = (await como(A).post(`/lancamentos/${id}/cobrar`, { enviarEmail: false })).body;
    // Outro processo pegou um token novo: o guardado deixa de valer.
    await cora.chamar('POST', 'https://matls-clients.api.stage.cora.com.br/token', { cert: '', key: '' });
    const r = await como(A).post(`/lancamentos/${id}/conferir-banco`);
    expect(r.status).toBe(200);
    expect(c.status).toBe('EMITIDA');
  });

  it('cadastra os avisos de pago e cancelado na Cora só com endereço https', async () => {
    const semHttps = await como(A).post(`/contas-bancarias/${conta.id}/ligar-avisos`, { origem: 'http://erp.exemplo.com' });
    expect(semHttps.status).toBe(400);
    const r = await como(A).post(`/contas-bancarias/${conta.id}/ligar-avisos`, { origem: 'https://erp.exemplo.com' });
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(true);
    const cadastros = cora.chamadas.filter((c) => c.url.endsWith('/endpoints'));
    expect(cadastros.map((c) => c.corpo.trigger)).toEqual(['paid', 'canceled']);
    expect(cadastros[0].corpo.url).toBe(`https://erp.exemplo.com${conta.webhookCaminho}`);
    expect(cadastros[0].corpo.resource).toBe('invoice');
  });
});
