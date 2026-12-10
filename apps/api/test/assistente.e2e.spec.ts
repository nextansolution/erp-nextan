/** Assistente (Claude): consultas com RLS, propostas que só gravam com confirmação, erros. A API da Anthropic é simulada. */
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
import { CLIENTE_ANTHROPIC, CLIENTE_IA_LOCAL } from '../src/assistente/assistente.service';
import { hoje, somarDias } from '../src/common/datas';
import { rodarMigracoes } from '../src/db/migrate';

type Bloco = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown };
/** Roteiro: cada item é a resposta do "Claude" a uma chamada; pode olhar o pedido recebido. */
type Passo = Bloco[] | ((pedido: any) => Bloco[]) | Error;

class ClaudeFalso {
  roteiro: Passo[] = [];
  pedidos: any[] = [];
  messages = {
    create: async (pedido: any) => {
      this.pedidos.push(structuredClone(pedido));
      const passo = this.roteiro.shift();
      if (!passo) throw new Error('roteiro acabou');
      if (passo instanceof Error) throw passo;
      const content = typeof passo === 'function' ? passo(pedido) : passo;
      return { id: 'msg', type: 'message', role: 'assistant', model: pedido.model, content, stop_reason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage: {} };
    },
  };
}

/** Resultado da última ferramenta enviada ao Claude. */
const ultimoResultado = (pedido: any) => {
  const m = pedido.messages[pedido.messages.length - 1];
  return m.content[m.content.length - 1];
};

describe('ERP NEXTAN, assistente (Claude)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const claude = new ClaudeFalso();
  const iaLocal = new ClaudeFalso();
  let A: string;
  let B: string;
  let leitura: string;
  let maria: string;
  let fornecedor: string;
  let devido: string;
  const h = hoje();

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    put: (url: string, corpo: object = {}) => http.put(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });
  const perguntar = (token: string, texto: string) => como(token).post('/assistente/conversar', { mensagens: [{ papel: 'usuario', texto }] });

  beforeAll(async () => {
    const owner = new Pool({ connectionString: OWNER_URL });
    await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    await owner.end();
    await rodarMigracoes(OWNER_URL);
    const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CLIENTE_ANTHROPIC).useValue(claude).overrideProvider(CLIENTE_IA_LOCAL).useValue(iaLocal).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = request(app.getHttpServer());
    A = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin A', email: 'a@a.com', senha: 'senha-forte-123' } })).body.token;
    B = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Outra', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } })).body.token;
    await como(A).post('/usuarios', { nome: 'Só Leitura', email: 'l@a.com', senha: 'senha-forte-123', perfil: 'LEITURA' });
    leitura = (await http.post('/api/auth/login').send({ email: 'l@a.com', senha: 'senha-forte-123' })).body.token;
    maria = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'Maria Souza' })).body.id;
    fornecedor = (await como(A).post('/pessoas', { tipoPessoa: 'PJ', documento: '11222333000181', nome: 'Imobiliária Centro', ehCliente: false, ehFornecedor: true })).body.id;
    devido = (await como(A).post('/lancamentos', { tipo: 'RECEBER', pessoaId: maria, descricao: 'Mensalidade novembro', valor: 250, vencimento: somarDias(h, -10) })).body.id;
  });

  beforeEach(() => {
    claude.roteiro = [];
    claude.pedidos = [];
  });

  afterAll(async () => {
    await app?.close();
  });

  it('informa que está ligado', async () => {
    expect((await como(A).get('/assistente/status')).body).toMatchObject({ ativo: true, provedor: 'ANTHROPIC' });
  });

  it('consulta o resumo financeiro e responde com o texto do Claude', async () => {
    claude.roteiro = [
      [{ type: 'tool_use', id: 't1', name: 'resumo_financeiro', input: {} }],
      (pedido) => {
        const r = ultimoResultado(pedido);
        expect(r.type).toBe('tool_result');
        expect(r.is_error).toBeUndefined();
        expect(JSON.parse(r.content).receber.vencido).toBe('250.00');
        return [{ type: 'text', text: 'Você tem R$ 250,00 vencidos.' }];
      },
    ];
    const r = await perguntar(A, 'quanto tenho vencido?');
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ resposta: 'Você tem R$ 250,00 vencidos.', propostas: [], consultas: ['Resumo financeiro'] });
    // Instruções em português, com a empresa e o modelo padrão; ferramentas estritas.
    const p = claude.pedidos[0];
    expect(p.model).toBe('claude-opus-5-5');
    expect(p.system).toContain('NEXTAN');
    expect(p.tools.every((t: any) => t.strict === true && t.input_schema.additionalProperties === false)).toBe(true);
  });

  it('nunca enxerga dados de outra empresa', async () => {
    claude.roteiro = [
      [{ type: 'tool_use', id: 't1', name: 'listar_lancamentos', input: { tipo: 'RECEBER' } }],
      (pedido) => {
        expect(JSON.parse(ultimoResultado(pedido).content)).toMatchObject({ total: 0, lancamentos: [] });
        return [{ type: 'text', text: 'Nada.' }];
      },
    ];
    expect((await perguntar(B, 'liste meus recebíveis')).status).toBe(200);
  });

  it('propõe a baixa sem gravar; só grava quando o usuário confirma pela rota normal', async () => {
    claude.roteiro = [
      [{ type: 'tool_use', id: 't1', name: 'buscar_pessoas', input: { busca: 'Maria' } }],
      (pedido) => {
        expect(ultimoResultado(pedido).content).toContain(maria);
        return [{ type: 'tool_use', id: 't2', name: 'listar_lancamentos', input: { tipo: 'RECEBER', pessoaId: maria, status: 'VENCIDO' } }];
      },
      (pedido) => {
        const id = JSON.parse(ultimoResultado(pedido).content).lancamentos[0].id;
        return [{ type: 'tool_use', id: 't3', name: 'propor_baixa', input: { lancamentoId: id, motivo: 'Maria pagou por Pix' } }];
      },
      (pedido) => {
        expect(ultimoResultado(pedido).content).toContain('aguardando a confirmação');
        return [{ type: 'text', text: 'Deixei a baixa pronta para você confirmar.' }];
      },
    ];
    const r = (await perguntar(A, 'a Maria pagou a mensalidade de novembro, dá baixa')).body;
    expect(r.propostas).toHaveLength(1);
    const p = r.propostas[0];
    expect(p).toMatchObject({ tipo: 'BAIXA', requisicao: { metodo: 'POST', caminho: `/lancamentos/${devido}/baixa`, corpo: { valorPago: 250, pagoEm: h } } });
    expect(p.titulo).toContain('Maria Souza');
    expect(r.consultas).toEqual(['Clientes e fornecedores', 'Contas a receber/pagar']);

    // Nada mudou ainda.
    const antes = (await como(A).get(`/lancamentos?tipo=RECEBER&pessoaId=${maria}`)).body.dados[0];
    expect(antes.status).toBe('ABERTO');

    // Perfil só leitura não consegue confirmar; o admin consegue.
    expect((await como(leitura).post(p.requisicao.caminho, p.requisicao.corpo)).status).toBe(403);
    const ok = await como(A).post(p.requisicao.caminho, p.requisicao.corpo);
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('PAGO');
  });

  it('propõe conta a pagar com o corpo que a rota de lançamentos aceita', async () => {
    claude.roteiro = [
      [{ type: 'tool_use', id: 't1', name: 'propor_conta_pagar', input: { pessoaId: fornecedor, descricao: 'Aluguel dezembro', valor: 1800, vencimento: somarDias(h, 5), categoria: 'Aluguel', motivo: 'Lançar aluguel' } }],
      [{ type: 'text', text: 'Pronto para confirmar.' }],
    ];
    const p = (await perguntar(A, 'lança o aluguel de 1800 da imobiliária')).body.propostas[0];
    expect(p.tipo).toBe('CONTA_PAGAR');
    expect(p.titulo).toContain('Imobiliária Centro');
    const criado = await como(A).post(p.requisicao.caminho, p.requisicao.corpo);
    expect(criado.status).toBe(201);
  });

  it('devolve erro para a ferramenta quando os parâmetros são inválidos ou o id é de outra empresa', async () => {
    claude.roteiro = [
      [{ type: 'tool_use', id: 't1', name: 'listar_lancamentos', input: { tipo: 'QUALQUER' } }],
      (pedido) => {
        expect(ultimoResultado(pedido)).toMatchObject({ is_error: true });
        return [{ type: 'tool_use', id: 't2', name: 'propor_baixa', input: { lancamentoId: devido, motivo: 'teste' } }];
      },
      (pedido) => {
        // Para a empresa B, o lançamento da A não existe (RLS).
        expect(ultimoResultado(pedido)).toMatchObject({ is_error: true });
        return [{ type: 'text', text: 'Não encontrei.' }];
      },
    ];
    const r = (await perguntar(B, 'dá baixa')).body;
    expect(r.propostas).toEqual([]);
  });

  it('valida a conversa e traduz falhas da API para português', async () => {
    expect((await como(A).post('/assistente/conversar', { mensagens: [] })).status).toBe(400);
    expect((await como(A).post('/assistente/conversar', { mensagens: [{ papel: 'assistente', texto: 'oi' }] })).status).toBe(400);
    claude.roteiro = [new Error('rede caiu')];
    const r = await perguntar(A, 'oi');
    expect(r.status).toBe(503);
    expect(r.body.message).toContain('assistente');
  });

  it('escolha da IA em Integrações: só administrador, chave nunca volta, cada empresa a sua', async () => {
    expect((await como(leitura).get('/ia')).status).toBe(403);
    expect((await como(A).put('/ia', { provedor: 'ANTHROPIC', chaveAnthropic: 'abc' })).status).toBe(400);
    const salvo = await como(A).put('/ia', { provedor: 'ANTHROPIC', chaveAnthropic: 'sk-ant-chave-de-teste', modeloAnthropic: 'claude-haiku-5-5' });
    expect(salvo.status).toBe(200);
    expect(salvo.body).toMatchObject({ provedor: 'ANTHROPIC', chaveConfigurada: true, modeloAnthropic: 'claude-haiku-5-5' });
    const lido = (await como(A).get('/ia')).body;
    expect(JSON.stringify(lido)).not.toContain('sk-ant-chave-de-teste');
    expect(lido.emUso).toMatchObject({ provedor: 'ANTHROPIC', modelo: 'claude-haiku-5-5' });
    expect(lido.opcoes.LOCAL.observacoes.length).toBeGreaterThan(2);
    // Outra empresa continua com a configuração do servidor.
    expect((await como(B).get('/ia')).body).toMatchObject({ provedor: null, chaveConfigurada: false });
  });

  it('IA gratuita local: conversa sem os campos que ela não entende', async () => {
    expect((await como(A).put('/ia', { provedor: 'LOCAL' })).status).toBe(200);
    expect((await como(A).get('/assistente/status')).body).toMatchObject({ ativo: true, provedor: 'LOCAL' });
    iaLocal.roteiro = [[{ type: 'text', text: 'Oi, sou a IA local.' }]];
    const r = await perguntar(A, 'oi');
    expect(r.body.resposta).toBe('Oi, sou a IA local.');
    const p = iaLocal.pedidos[0];
    expect(p.model).toBe('qwen3-vl:4b');
    expect(p.output_config).toBeUndefined();
    expect(p.thinking).toEqual({ type: 'disabled' });
    expect(p.tools.some((t: any) => 'strict' in t)).toBe(false);
    expect(claude.pedidos).toHaveLength(0);
    // O teste da tela fala com a IA escolhida.
    iaLocal.roteiro = [[{ type: 'text', text: 'funcionando' }]];
    expect((await como(A).post('/ia/testar')).body).toMatchObject({ ok: true });
    await como(A).put('/ia', { provedor: 'ANTHROPIC' });
  });

  it('fica desligado sem chave da API e sem IA local, sem afetar o resto do ERP', async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CLIENTE_ANTHROPIC).useValue(null).compile();
    const desligado = mod.createNestApplication();
    desligado.setGlobalPrefix('api');
    await desligado.init();
    const h2 = request(desligado.getHttpServer());
    expect((await h2.get('/api/assistente/status').set('Authorization', `Bearer ${B}`)).body).toMatchObject({ ativo: false });
    const r = await h2.post('/api/assistente/conversar').set('Authorization', `Bearer ${B}`).send({ mensagens: [{ papel: 'usuario', texto: 'oi' }] });
    expect(r.status).toBe(503);
    expect(r.body.message).toContain('Integrações');
    await desligado.close();
  });
});
