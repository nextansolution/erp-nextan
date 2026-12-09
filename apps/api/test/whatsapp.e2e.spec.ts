/** WhatsApp da equipe com o ERP: webhook da Meta, despesa por texto/áudio/foto, confirmação, boleto ao cliente. Meta e Claude simulados. */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';
process.env.ROTINAS_DESLIGADAS = 'true';
process.env.WHATSAPP_SIMULADO = 'true';
process.env.EMAIL_SIMULADO = 'true';

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createHmac } from 'node:crypto';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CLIENTE_ANTHROPIC } from '../src/assistente/assistente.service';
import { hoje, somarDias } from '../src/common/datas';
import { chaveCelular, numeroInternacional } from '../src/common/celular';
import { rodarMigracoes } from '../src/db/migrate';
import { TransporteWhatsapp, TransporteWhatsappSimulado } from '../src/whatsapp/cloud-api';
import { Transcritor, TranscritorSimulado } from '../src/whatsapp/transcricao';
import { WhatsappService } from '../src/whatsapp/whatsapp.service';

type Bloco = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown };
type Passo = Bloco[] | ((pedido: any) => Bloco[]);

class ClaudeFalso {
  roteiro: Passo[] = [];
  pedidos: any[] = [];
  messages = {
    create: async (pedido: any) => {
      this.pedidos.push(structuredClone(pedido));
      const passo = this.roteiro.shift();
      if (!passo) throw new Error('roteiro acabou');
      const content = typeof passo === 'function' ? passo(pedido) : passo;
      return { id: 'msg', type: 'message', role: 'assistant', model: pedido.model, content, stop_reason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage: {} };
    },
  };
}
const ultimoResultado = (pedido: any) => {
  const m = pedido.messages[pedido.messages.length - 1];
  return m.content[m.content.length - 1];
};

describe('ERP NEXTAN, WhatsApp', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const claude = new ClaudeFalso();
  const meta = new TransporteWhatsappSimulado();
  let servico: WhatsappService;
  let A: string;
  let B: string;
  let empresaA: string;
  let conta: any;
  let operacional: string;
  let cliente: string;
  let receber: string;
  const h = hoje();
  const CEL_ADMIN = '5541999991111';
  const SEGREDO = 'segredo-do-app';

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    put: (url: string, corpo: object = {}) => http.put(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    patch: (url: string, corpo: object = {}) => http.patch(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });

  let seq = 0;
  /** Manda um aviso da Meta assinado e espera o ERP terminar de processar. */
  const aviso = async (mensagem: object, opcoes: { assinatura?: string; caminho?: string } = {}) => {
    const corpo = JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: 'waba', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '123456789' }, messages: [{ id: `wamid.${++seq}`, timestamp: '1', ...mensagem }] } }] }],
    });
    const assinatura = opcoes.assinatura ?? `sha256=${createHmac('sha256', SEGREDO).update(corpo).digest('hex')}`;
    const r = await http
      .post(opcoes.caminho ?? `/api${conta.webhookCaminho.replace(/^\/api/, '')}`)
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', assinatura)
      .send(corpo);
    await Promise.all([...servico.emAndamento]);
    return r;
  };
  const enviadosPara = (n: string) => meta.enviados.filter((e) => e.para === n);
  const ultimoPara = (n: string) => enviadosPara(n).at(-1)!.envio as any;

  beforeAll(async () => {
    const owner = new Pool({ connectionString: OWNER_URL });
    await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    await owner.end();
    await rodarMigracoes(OWNER_URL);
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(CLIENTE_ANTHROPIC)
      .useValue(claude)
      .overrideProvider(TransporteWhatsapp)
      .useValue(meta)
      .overrideProvider(Transcritor)
      .useValue(new TranscritorSimulado())
      .compile();
    app = mod.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api');
    await app.init();
    servico = app.get(WhatsappService);
    http = request(app.getHttpServer());
    const ra = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin A', email: 'a@a.com', senha: 'senha-forte-123' } })).body;
    A = ra.token;
    empresaA = ra.usuario?.empresaId ?? ra.empresa?.id;
    B = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Outra', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } })).body.token;

    const admins = (await como(A).get('/usuarios')).body;
    expect((await como(A).patch(`/usuarios/${admins[0].id}`, { whatsapp: '(41) 99999-1111' })).body.whatsapp).toBe(CEL_ADMIN);
    expect((await como(A).post('/usuarios', { nome: 'Técnico', email: 't@a.com', senha: 'senha-forte-123', perfil: 'OPERACIONAL', whatsapp: '41 98888-2222' })).status).toBe(201);
    operacional = '5541988882222';

    cliente = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'Padaria Pão Bom', whatsapp: '41977773333', whatsappOptin: true })).body.id;
    await como(A).post('/contas-bancarias', { nome: 'Banco', provedor: 'SIMULADO' });
    receber = (await como(A).post('/lancamentos', { tipo: 'RECEBER', pessoaId: cliente, descricao: 'Mensalidade dezembro', valor: 350, vencimento: somarDias(h, 5) })).body.id;
    expect((await como(A).post(`/lancamentos/${receber}/cobrar`)).status).toBe(201);
  });

  beforeEach(() => {
    claude.roteiro = [];
    claude.pedidos = [];
  });

  afterAll(async () => {
    await app?.close();
  });

  it('normaliza celular com e sem o 9 da frente', () => {
    expect(numeroInternacional('(41) 99999-1111')).toBe('5541999991111');
    expect(chaveCelular('554199991111')).toBe(chaveCelular('5541999991111'));
  });

  it('não deixa o mesmo celular em dois usuários', async () => {
    const r = await como(A).post('/usuarios', { nome: 'Outro', email: 'o@a.com', senha: 'senha-forte-123', perfil: 'LEITURA', whatsapp: '554199991111' });
    expect(r.status).toBe(409);
  });

  it('cadastra o número sem devolver o token e mostra a URL do webhook', async () => {
    expect((await como(A).put('/whatsapp/conta', { phoneNumberId: 'abc' })).status).toBe(400);
    const r = await como(A).put('/whatsapp/conta', { phoneNumberId: '123456789', token: 'token-secreto', appSecret: SEGREDO, modeloBoleto: 'boleto_cobranca' });
    expect(r.status).toBe(200);
    conta = r.body;
    expect(JSON.stringify(conta)).not.toContain('token-secreto');
    expect(conta).toMatchObject({ tokenConfigurado: true, appSecretConfigurado: true });
    expect(conta.webhookCaminho).toMatch(/^\/api\/webhooks\/whatsapp\/[0-9a-f-]{36}\/[0-9a-f]{48}$/);
    // Operacional não mexe na configuração; outra empresa não vê.
    expect((await como(B).get('/whatsapp/conta')).body).toEqual({});
    expect((await como(A).post('/whatsapp/conta/testar')).body.ok).toBe(true);
  });

  it('a Meta confirma o webhook com o token de verificação', async () => {
    const base = conta.webhookCaminho;
    const ok = await http.get(`${base}?hub.mode=subscribe&hub.verify_token=${conta.tokenVerificacao}&hub.challenge=12345`);
    expect(ok.status).toBe(200);
    expect(ok.text).toBe('12345');
    expect((await http.get(`${base}?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=1`)).status).toBe(403);
  });

  it('recusa aviso com assinatura errada ou token errado', async () => {
    expect((await aviso({ from: CEL_ADMIN, type: 'text', text: { body: 'oi' } }, { assinatura: 'sha256=00' })).status).toBe(403);
    expect((await aviso({ from: CEL_ADMIN, type: 'text', text: { body: 'oi' } }, { caminho: conta.webhookCaminho.replace(/[0-9a-f]{48}$/, 'f'.repeat(48)) })).status).toBe(404);
    expect(claude.pedidos).toHaveLength(0);
  });

  it('"gastei 120 de gasolina": propõe a despesa e só lança depois do Confirmar', async () => {
    claude.roteiro = [
      (pedido) => {
        expect(pedido.system).toContain('WhatsApp');
        expect(pedido.messages.at(-1).content[0].text).toBe('gastei 120 de gasolina');
        return [{ type: 'tool_use', id: 't1', name: 'propor_despesa', input: { descricao: 'Gasolina', valor: 120, data: h, pago: true, categoria: 'Combustível', motivo: 'Abastecimento' } }];
      },
      [{ type: 'text', text: 'Montei a despesa, confira:' }],
    ];
    // A Meta pode mandar o número sem o 9: o ERP reconhece igual.
    const r = await aviso({ from: '554199991111', type: 'text', text: { body: 'gastei 120 de gasolina' } });
    expect(r.status).toBe(200);
    const botoes = ultimoPara('554199991111');
    expect(botoes.tipo).toBe('botoes');
    expect(botoes.texto).toContain('Despesa paga: Gasolina, R$');
    const antes = (await como(A).get('/lancamentos?tipo=PAGAR')).body;
    expect(antes.dados ?? antes).toHaveLength(0);

    await aviso({ from: '554199991111', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: botoes.botoes[0].id, title: 'Confirmar' } } });
    expect(ultimoPara('554199991111').texto).toContain('✅ Feito');
    const depois = (await como(A).get('/lancamentos?tipo=PAGAR')).body;
    const lista = depois.dados ?? depois;
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ descricao: 'Gasolina', valor: '120.00', status: 'PAGO', categoria: 'Combustível' });

    // Toque duplo no botão não lança de novo.
    await aviso({ from: CEL_ADMIN, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: botoes.botoes[0].id, title: 'Confirmar' } } });
    expect(ultimoPara(CEL_ADMIN).texto).toContain('já foi confirmada');
    expect(((await como(A).get('/lancamentos?tipo=PAGAR')).body.dados ?? []).length).toBe(1);
  });

  it('a mesma mensagem reenviada pela Meta é processada uma vez só', async () => {
    claude.roteiro = [[{ type: 'text', text: 'Oi!' }]];
    const msg = { id: 'wamid.repetida', from: CEL_ADMIN, type: 'text', text: { body: 'oi' } };
    await aviso(msg);
    await aviso(msg);
    expect(claude.pedidos).toHaveLength(1);
  });

  it('áudio é transcrito, e "não" cancela sem lançar', async () => {
    meta.midias.set('audio-1', { dados: Buffer.from('almocei 45 reais'), tipo: 'audio/ogg; codecs=opus' });
    claude.roteiro = [
      (pedido) => {
        expect(JSON.stringify(pedido.messages.at(-1))).toContain('(áudio transcrito) almocei 45 reais');
        return [{ type: 'tool_use', id: 't1', name: 'propor_despesa', input: { descricao: 'Almoço', valor: 45, data: h, pago: true, motivo: 'Almoço' } }];
      },
      [{ type: 'text', text: 'Confere?' }],
    ];
    await aviso({ from: CEL_ADMIN, type: 'audio', audio: { id: 'audio-1', mime_type: 'audio/ogg' } });
    expect(ultimoPara(CEL_ADMIN).tipo).toBe('botoes');
    await aviso({ from: CEL_ADMIN, type: 'text', text: { body: 'não' } });
    expect(ultimoPara(CEL_ADMIN).texto).toContain('Cancelado');
    expect(((await como(A).get('/lancamentos?tipo=PAGAR')).body.dados ?? []).length).toBe(1);
  });

  it('foto do cupom vai para o Claude como imagem', async () => {
    meta.midias.set('foto-1', { dados: Buffer.from('jpeg-falso'), tipo: 'image/jpeg' });
    claude.roteiro = [
      (pedido) => {
        const blocos = pedido.messages.at(-1).content;
        expect(blocos[0]).toMatchObject({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg' } });
        return [{ type: 'text', text: 'Não consegui ler o valor. Quanto foi?' }];
      },
    ];
    await aviso({ from: CEL_ADMIN, type: 'image', image: { id: 'foto-1', mime_type: 'image/jpeg' } });
    expect(ultimoPara(CEL_ADMIN).texto).toContain('Quanto foi');
  });

  it('perfil operacional recebe a proposta mas não consegue confirmar', async () => {
    claude.roteiro = [[{ type: 'tool_use', id: 't1', name: 'propor_despesa', input: { descricao: 'Estacionamento', valor: 20, data: h, pago: true, motivo: 'Estacionamento' } }], [{ type: 'text', text: 'ok' }]];
    await aviso({ from: operacional, type: 'text', text: { body: 'paguei 20 de estacionamento' } });
    const b = ultimoPara(operacional);
    await aviso({ from: operacional, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: b.botoes[0].id, title: 'Confirmar' } } });
    expect(ultimoPara(operacional).texto).toContain('Seu perfil não tem acesso');
  });

  it('número desconhecido não fala com o assistente; cliente entra no histórico dele', async () => {
    await aviso({ from: '5511900001111', type: 'text', text: { body: 'quanto tem no caixa?' } });
    expect(claude.pedidos).toHaveLength(0);
    expect(enviadosPara('5511900001111')).toHaveLength(0);
    await aviso({ from: '5541977773333', type: 'text', text: { body: 'Bom dia, me manda o boleto?' } });
    const hist = (await como(A).get(`/mensagens?pessoaId=${cliente}`)).body;
    expect(JSON.stringify(hist)).toContain('me manda o boleto');
  });

  it('"o cliente pediu o boleto": envia ao WhatsApp do cliente só depois do Confirmar', async () => {
    claude.roteiro = [
      [{ type: 'tool_use', id: 't1', name: 'propor_envio_boleto', input: { lancamentoId: receber, canal: 'whatsapp', motivo: 'Cliente pediu o boleto' } }],
      [{ type: 'text', text: 'Pronto para enviar.' }],
    ];
    await aviso({ from: CEL_ADMIN, type: 'text', text: { body: 'manda o boleto da padaria pão bom' } });
    const b = ultimoPara(CEL_ADMIN);
    expect(b.texto).toContain('Enviar boleto de R$');
    expect(enviadosPara('5541977773333')).toHaveLength(0);
    await aviso({ from: CEL_ADMIN, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: b.botoes[0].id, title: 'Confirmar' } } });
    expect(ultimoPara(CEL_ADMIN).texto).toContain('✅ Feito');
    // O cliente escreveu há pouco (janela de 24 h aberta): vai como mensagem comum.
    const paraCliente = enviadosPara('5541977773333').map((e) => e.envio as any);
    expect(paraCliente.some((e) => e.tipo === 'texto' && e.texto.includes('R$ 350,00'))).toBe(true);
    const hist = (await como(A).get(`/mensagens?pessoaId=${cliente}`)).body;
    expect(JSON.stringify(hist)).toContain('Boleto R$');
  });

  it('cliente sem opt-in não recebe; fora da janela usa o modelo aprovado', async () => {
    const semOptin = (await como(A).post('/pessoas', { tipoPessoa: 'PF', nome: 'Sem Optin', whatsapp: '41966664444', documento: '11144477735' })).body.id;
    const l = (await como(A).post('/lancamentos', { tipo: 'RECEBER', pessoaId: semOptin, descricao: 'Serviço', valor: 90, vencimento: somarDias(h, 3) })).body.id;
    await como(A).post(`/lancamentos/${l}/cobrar`);
    const r = await como(A).post(`/lancamentos/${l}/enviar-whatsapp`);
    expect(r.status).toBe(400);
    expect(r.body.message).toContain('opt-in');

    await como(A).patch(`/pessoas/${semOptin}`, { whatsappOptin: true });
    const ok = await como(A).post(`/lancamentos/${l}/enviar-whatsapp`);
    expect(ok.status).toBe(200);
    const e = ultimoPara('5541966664444');
    expect(e).toMatchObject({ tipo: 'modelo', nome: 'boleto_cobranca', idioma: 'pt_BR' });
    expect(e.parametros[1]).toContain('90,00');
  });

  it('simulador da tela conversa sem a Meta e confirma pelo botão', async () => {
    claude.roteiro = [
      [{ type: 'tool_use', id: 't1', name: 'propor_despesa', input: { descricao: 'Pedágio', valor: 12.5, data: h, pago: true, motivo: 'Pedágio' } }],
      [{ type: 'text', text: 'Confira:' }],
    ];
    const r = await como(A).post('/whatsapp/simulador', { audioTexto: 'paguei 12 e 50 de pedágio' });
    expect(r.status).toBe(200);
    const botoes = r.body.respostas.find((x: any) => x.tipo === 'botoes');
    expect(botoes.texto).toContain('Pedágio');
    const c = await como(A).post('/whatsapp/simulador', { botaoId: botoes.botoes[0].id });
    expect(c.body.respostas[0].texto).toContain('✅ Feito');
    const hist = (await como(A).get('/whatsapp/simulador')).body;
    expect(hist.some((m: any) => m.texto === 'paguei 12 e 50 de pedágio')).toBe(true);
    // Outra empresa não confirma a pendência de A.
    const outra = await como(B).post('/whatsapp/simulador', { botaoId: botoes.botoes[0].id });
    expect(outra.body.respostas[0].texto).toContain('Não achei');
  });
});
