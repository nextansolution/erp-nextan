/**
 * Fase 2: contratos, parcelas, emissão em banco escolhido, webhook e suspensão.
 * Usa o banco SIMULADO no lugar de Cora/C6.
 */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';
process.env.ROTINAS_DESLIGADAS = 'true';

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { hoje, somarDias } from '../src/common/datas';
import { rodarMigracoes } from '../src/db/migrate';

describe('ERP NEXTAN, Fase 2: contratos e cobrança', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let A: string;
  let B: string;
  let empresaA: string;
  let contaCora: any;
  let contaC6: any;
  let cliente1: string;
  let cliente2: string;
  let contrato1: any;
  let contrato2: any;
  let contrato3: any;

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    patch: (url: string, corpo: object) => http.patch(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });
  const lancamentosDe = async (contratoId: string) => (await como(A).get(`/lancamentos?contratoId=${contratoId}&porPagina=200`)).body.dados;

  beforeAll(async () => {
    const owner = new Pool({ connectionString: OWNER_URL });
    await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    await owner.end();
    await rodarMigracoes(OWNER_URL);
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = request(app.getHttpServer());

    const a = await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin A', email: 'a@a.com', senha: 'senha-forte-123' } });
    A = a.body.token;
    if (!a.body.empresa) throw new Error(JSON.stringify(a.body));
    empresaA = a.body.empresa.id;
    const b = await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Outra', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } });
    B = b.body.token;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('cadastra contas bancárias; a primeira vira a padrão e credenciais nunca voltam', async () => {
    contaCora = (await como(A).post('/contas-bancarias', { nome: 'Cora', provedor: 'SIMULADO', credenciais: { clientId: 'x', segredo: 'y' } })).body;
    contaC6 = (await como(A).post('/contas-bancarias', { nome: 'C6', provedor: 'SIMULADO' })).body;
    expect(contaCora.padrao).toBe(true);
    expect(contaC6.padrao).toBe(false);
    // O Simulado não usa credenciais: o que vier é descartado.
    expect(contaCora.credenciaisConfiguradas).toBe(false);
    expect(JSON.stringify(contaCora)).not.toContain('"y"');
    expect(contaCora.webhookToken).toBeUndefined();
  });

  it('cria clientes, um deles cobrado pelo C6', async () => {
    cliente1 = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'Cliente Um' })).body.id;
    const c2 = await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '11144477735', nome: 'Cliente Dois', contaCobrancaId: contaC6.id });
    expect(c2.status).toBe(201);
    cliente2 = c2.body.id;
  });

  it('não aceita conta bancária de outra empresa', async () => {
    const r = await como(B).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'X', contaCobrancaId: contaCora.id });
    expect(r.status).toBe(400);
  });

  it('cria contratos com itens e numeração sequencial', async () => {
    const r1 = await como(A).post('/contratos', {
      clienteId: cliente1,
      descricao: 'Suporte e hospedagem',
      dataInicio: '2026-01-21',
      diaVencimento: 10,
      diasParaSuspensao: 15,
      itens: [
        { descricao: 'Suporte', valorUnitario: '300,00' },
        { descricao: 'Hospedagem', quantidade: 2, valorUnitario: 50 },
      ],
    });
    expect(r1.status).toBe(201);
    contrato1 = r1.body;
    expect(contrato1.numero).toBe(1);
    expect(contrato1.valor).toBe('400.00');

    contrato2 = (await como(A).post('/contratos', { clienteId: cliente2, descricao: 'Plano básico', dataInicio: '2026-01-01', diaVencimento: 5, itens: [{ descricao: 'Plano', valorUnitario: 100 }] })).body;
    contrato3 = (
      await como(A).post('/contratos', {
        clienteId: cliente1,
        descricao: 'Licença anual',
        dataInicio: '2026-01-01',
        diaVencimento: 10,
        periodicidade: 'ANUAL',
        contaCobrancaId: contaC6.id,
        indiceReajuste: 'IPCA',
        itens: [{ descricao: 'Licença', valorUnitario: 50 }],
      })
    ).body;
    expect(contrato2.numero).toBe(2);
    expect(contrato3.proximoReajuste).toBe('2027-01-01');

    const lista = await como(A).get('/contratos?busca=Cliente Um');
    expect(lista.body.total).toBe(2);
  });

  it('a rotina gera as parcelas e emite as que vencem em até 10 dias, no banco certo', async () => {
    const r = await como(A).post('/rotinas/cobranca', { hoje: '2026-01-25' });
    expect(r.status).toBe(200);
    // Jan+Fev do contrato 1 e 2, e Jan do anual = 5 parcelas. Vencem até 04/02: contrato 2 (05/01) e anual (10/01).
    expect(r.body).toEqual({ reajustados: 0, geradas: 5, emitidas: 2, falhas: 0, suspensos: 0 });

    const l1 = await lancamentosDe(contrato1.id);
    const jan = l1.find((l: any) => l.competencia === '2026-01-01');
    expect(jan.valor).toBe('141.94'); // 11 de 31 dias de R$ 400
    expect(jan.vencimento).toBe('2026-02-10');
    expect(jan.descricao).toContain('proporcional');
    expect(jan.cobranca).toBeNull();

    const [l2] = (await lancamentosDe(contrato2.id)).filter((l: any) => l.competencia === '2026-01-01');
    expect(l2.cobranca.status).toBe('EMITIDA');
    expect(l2.contaBancariaId).toBe(contaC6.id); // banco do cliente
    const [l3] = await lancamentosDe(contrato3.id);
    expect(l3.contaBancariaId).toBe(contaC6.id); // banco do contrato

    const denovo = await como(A).post('/rotinas/cobranca', { hoje: '2026-01-25' });
    expect(denovo.body).toEqual({ reajustados: 0, geradas: 0, emitidas: 0, falhas: 0, suspensos: 0 });
  });

  it('permite escolher o banco na hora e cancela a cobrança anterior', async () => {
    const jan = (await lancamentosDe(contrato1.id)).find((l: any) => l.competencia === '2026-01-01');
    const noC6 = await como(A).post(`/lancamentos/${jan.id}/cobrar`, { contaBancariaId: contaC6.id });
    expect(noC6.status).toBe(201);
    expect(noC6.body.contaBancariaId).toBe(contaC6.id);
    expect(noC6.body.linhaDigitavel).toBeTruthy();

    const naCora = await como(A).post(`/lancamentos/${jan.id}/cobrar`, { contaBancariaId: contaCora.id });
    expect(naCora.body.contaBancariaId).toBe(contaCora.id);
    const hist = (await como(A).get(`/lancamentos/${jan.id}/cobrancas`)).body;
    expect(hist.map((c: any) => c.status).sort()).toEqual(['CANCELADA', 'EMITIDA']);

    // Pedir de novo no mesmo banco devolve a mesma cobrança (não duplica).
    const igual = await como(A).post(`/lancamentos/${jan.id}/cobrar`, { contaBancariaId: contaCora.id });
    expect(igual.body.id).toBe(naCora.body.id);
  });

  it('dá baixa sozinho quando o banco avisa o pagamento, uma vez só', async () => {
    const [l2] = (await lancamentosDe(contrato2.id)).filter((l: any) => l.competencia === '2026-01-01');
    const [cob] = (await como(A).get(`/lancamentos/${l2.id}/cobrancas`)).body;
    const contas = (await como(A).get('/contas-bancarias')).body;
    const c6 = contas.find((c: any) => c.id === contaC6.id);
    const url = c6.webhookCaminho;

    const corpo = { id: cob.idExterno, evento: 'pago', valor: '100.00', data: '2026-01-26' };
    expect((await http.post(url.replace(/\/[^/]+$/, '/token-errado')).send(corpo)).status).toBe(404);
    const r = await http.post(url).send(corpo);
    expect(r.body).toEqual({ ok: true, resultado: 'baixa feita' });
    expect((await http.post(url).send(corpo)).body).toEqual({ ok: true, repetido: true });

    const [pago] = (await lancamentosDe(contrato2.id)).filter((l: any) => l.competencia === '2026-01-01');
    expect(pago.status).toBe('PAGO');
    expect(pago.pagoEm).toBe('2026-01-26');
    expect(pago.cobranca.status).toBe('PAGA');
  });

  it('suspende contrato atrasado, marca inadimplente e reativa ao pagar', async () => {
    const r = await como(A).post('/rotinas/cobranca', { hoje: '2026-03-01' });
    expect(r.body.suspensos).toBe(1);
    expect((await como(A).get(`/contratos/${contrato1.id}`)).body.status).toBe('SUSPENSO');
    expect((await como(A).get(`/pessoas/${cliente1}`)).body.situacao).toBe('INADIMPLENTE');

    for (const l of await lancamentosDe(contrato1.id)) {
      if (l.vencimento <= '2026-02-28') expect((await como(A).post(`/lancamentos/${l.id}/baixa`, { pagoEm: '2026-03-02' })).status).toBe(200);
      else await como(A).post(`/lancamentos/${l.id}/cancelar`);
    }
    expect((await como(A).get(`/contratos/${contrato1.id}`)).body.status).toBe('ATIVO');
    const hist = (await como(A).get(`/lancamentos/${(await lancamentosDe(contrato1.id))[0].id}/cobrancas`)).body;
    expect(hist.every((c: any) => c.status !== 'EMITIDA')).toBe(true); // pagou por fora: boleto cancelado
  });

  it('isola cobranças e contratos entre empresas', async () => {
    expect((await como(B).get('/lancamentos')).body.total).toBe(0);
    expect((await como(B).get('/contratos')).body.total).toBe(0);
    expect((await como(B).get(`/contratos/${contrato1.id}`)).status).toBe(404);
    const [l] = await lancamentosDe(contrato2.id);
    expect((await como(B).post(`/lancamentos/${l.id}/cobrar`, {})).status).toBe(404);
    // Webhook com empresa trocada não encontra a conta.
    const c6 = (await como(A).get('/contas-bancarias')).body.find((c: any) => c.id === contaC6.id);
    const urlTrocada = c6.webhookCaminho.replace(empresaA, '00000000-0000-0000-0000-000000000000');
    expect((await http.post(urlTrocada).send({ id: 'x', evento: 'pago' })).status).toBe(404);
  });

  it('edição parcial não volta campos ao padrão', async () => {
    // Contrato anual com IPCA: mudar só a descrição mantém periodicidade e índice.
    const c = await como(A).patch(`/contratos/${contrato3.id}`, { descricao: 'Licença anual (renovada)' });
    expect(c.status).toBe(200);
    const depois = (await como(A).get(`/contratos/${contrato3.id}`)).body;
    expect(depois.descricao).toBe('Licença anual (renovada)');
    expect(depois.periodicidade).toBe('ANUAL');
    expect(depois.indiceReajuste).toBe('IPCA');
    expect(depois.cobrarProporcional).toBe(true);

    // Fornecedor continua fornecedor.
    const f = (await como(A).post('/pessoas', { tipoPessoa: 'PJ', documento: '11222333000181', nome: 'Fornecedor', ehCliente: false, ehFornecedor: true })).body;
    expect((await como(A).patch(`/pessoas/${f.id}`, { nome: 'Fornecedor Ltda' })).status).toBe(200);
    const fd = (await como(A).get(`/pessoas/${f.id}`)).body;
    expect(fd.ehFornecedor).toBe(true);
    expect(fd.ehCliente).toBe(false);

    // Item mantém a unidade.
    const it = (await como(A).post('/itens', { codigo: 'HR', descricao: 'Hora técnica', tipo: 'SERVICO', unidade: 'H', preco: 150 })).body;
    expect((await como(A).patch(`/itens/${it.id}`, { descricao: 'Hora técnica avulsa' })).status).toBe(200);
    expect((await como(A).get(`/itens/${it.id}`)).body.unidade).toBe('H');

    // Conta padrão continua padrão ao trocar só o nome.
    expect((await como(A).patch(`/contas-bancarias/${contaCora.id}`, { nome: 'Cora principal' })).status).toBe(200);
    const cora = (await como(A).get('/contas-bancarias')).body.find((x: any) => x.id === contaCora.id);
    expect(cora.padrao).toBe(true);
  });

  it('cadastra vendedor e técnico e filtra cada papel na sua aba', async () => {
    const v = await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '39053344705', nome: 'Vendedor Teste', ehCliente: false, ehVendedor: true });
    expect(v.status).toBe(201);
    const t = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '86288366757', nome: 'Técnico Teste', ehCliente: false, ehTecnico: true, ehVendedor: true })).body;
    const ids = async (papel: string) => (await como(A).get(`/pessoas?papel=${papel}&porPagina=100`)).body.dados.map((p: any) => p.id);
    expect(await ids('vendedor')).toEqual(expect.arrayContaining([v.body.id, t.id]));
    expect(await ids('tecnico')).toEqual([t.id]);
    expect(await ids('cliente')).not.toContain(t.id);
    // Sem nenhum papel marcado não dá.
    const nada = await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '11144477735', nome: 'Ninguém', ehCliente: false });
    expect(nada.status).toBe(400);
    // Outra empresa não vê.
    expect((await como(B).get('/pessoas?papel=tecnico')).body.dados).toEqual([]);
  });

  it('aceita pessoa física sem CPF, mas exige o CPF para emitir boleto', async () => {
    const r = await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '', nome: 'Cliente Sem CPF', whatsapp: '41999998888' });
    expect(r.status).toBe(201);
    expect(r.body.documento).toBeNull();
    // Dois cadastros sem CPF convivem (o CPF só é único quando preenchido).
    expect((await como(A).post('/pessoas', { tipoPessoa: 'PF', nome: 'Outro Sem CPF' })).status).toBe(201);
    // Empresa continua precisando de CNPJ.
    const pj = await como(A).post('/pessoas', { tipoPessoa: 'PJ', documento: '', nome: 'Empresa Sem CNPJ' });
    expect(pj.status).toBe(400);
    expect(JSON.stringify(pj.body)).toContain('Informe o CNPJ');
    // Editar só o nome não apaga nada.
    expect((await como(A).patch(`/pessoas/${r.body.id}`, { nome: 'Cliente Sem CPF Ltda' })).status).toBe(200);
    const l = (await como(A).post('/lancamentos', { tipo: 'RECEBER', pessoaId: r.body.id, descricao: 'Serviço', valor: 80, vencimento: somarDias(hoje(), 3) })).body;
    const boleto = await como(A).post(`/lancamentos/${l.parcelas?.[0]?.id ?? l.id}/cobrar`, {});
    expect(boleto.status).toBe(400);
    expect(boleto.body.message).toContain('Cadastre o CPF');
    // Com o CPF preenchido, emite.
    expect((await como(A).patch(`/pessoas/${r.body.id}`, { tipoPessoa: 'PF', documento: '12345678062' })).status).toBe(200);
    expect((await como(A).post(`/lancamentos/${l.parcelas?.[0]?.id ?? l.id}/cobrar`, {})).status).toBe(201);
  });

  it('mostra o histórico do cliente e quanto ele deve', async () => {
    const c = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '74389612069', nome: 'Cliente Devedor' })).body;
    const atr = await como(A).post('/lancamentos', { tipo: 'RECEBER', pessoaId: c.id, descricao: 'Atrasada', valor: 100, vencimento: somarDias(hoje(), -5) });
    await como(A).post('/lancamentos', { tipo: 'RECEBER', pessoaId: c.id, descricao: 'Futura', valor: 50, vencimento: somarDias(hoje(), 5) });
    expect(atr.status).toBe(201);
    const naLista = (await como(A).get('/pessoas?papel=cliente&busca=Devedor')).body.dados[0];
    expect(naLista.vencido).toBe('100.00');
    const r = (await como(A).get(`/pessoas/${c.id}/resumo`)).body;
    expect(r.receber).toMatchObject({ aberto: '150.00', vencido: '100.00', qtdeVencidos: 1 });
    expect(r.pagar.vencido).toBe('0.00');
    expect(r.lancamentos).toHaveLength(2);
    expect(r.totais).toEqual({ contratos: 0, os: 0, pedidos: 0 });
    // Outra empresa não enxerga.
    expect((await como(B).get(`/pessoas/${c.id}/resumo`)).status).toBe(404);
    // Serviços contratados aparecem com itens e valor.
    const ct = (await como(A).get('/contratos?status=ATIVO')).body.dados[0];
    const rc = (await como(A).get(`/pessoas/${ct.cliente.id}/resumo`)).body;
    expect(rc.contratos[0]).toMatchObject({ status: 'ATIVO' });
    expect(rc.contratos[0].itens.length).toBeGreaterThan(0);
    expect(Number(rc.contratos[0].valor)).toBeGreaterThan(0);
  });
});
