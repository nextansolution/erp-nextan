/** Contabilidade do uso de IA: grava tokens e custo, franquia mensal, pacote extra e plano pela NEXTAN. A API da Anthropic é simulada. */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';
process.env.ROTINAS_DESLIGADAS = 'true';
process.env.PLATAFORMA_CNPJS = '11.222.333/0001-81';
process.env.IA_FRANQUIA_PADRAO = '2';

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { CLIENTE_ANTHROPIC } from '../src/ia/provedor';
import { rodarMigracoes } from '../src/db/migrate';
import { Medidor } from '../src/uso-ia/uso-ia.service';

type Bloco = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown };
const USO = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 500, cache_creation_input_tokens: 100 };

class ClaudeFalso {
  roteiro: (Bloco[] | Error)[] = [];
  chamadas = 0;
  messages = {
    create: async (pedido: any) => {
      this.chamadas++;
      const passo = this.roteiro.shift();
      if (!passo) throw new Error('roteiro acabou');
      if (passo instanceof Error) throw passo;
      return { id: 'msg', type: 'message', role: 'assistant', model: pedido.model, content: passo, stop_reason: passo.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage: USO };
    },
  };
}

describe('ERP NEXTAN, uso de IA e franquia', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const claude = new ClaudeFalso();
  let A: string; // NEXTAN (plataforma)
  let B: string; // empresa cliente
  let leituraB: string;
  let empresaB: string;
  let owner: Pool;

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    patch: (url: string, corpo: object = {}) => http.patch(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });
  const perguntar = (token: string, texto = 'oi') => como(token).post('/assistente/conversar', { mensagens: [{ papel: 'usuario', texto }] });
  const responde = (texto = 'Olá!') => claude.roteiro.push([{ type: 'text', text: texto }]);

  beforeAll(async () => {
    owner = new Pool({ connectionString: OWNER_URL });
    await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    await rodarMigracoes(OWNER_URL);
    const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CLIENTE_ANTHROPIC).useValue(claude).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = request(app.getHttpServer());
    A = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin A', email: 'a@a.com', senha: 'senha-forte-123' } })).body.token;
    B = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Cliente B', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } })).body.token;
    await como(B).post('/usuarios', { nome: 'Leitura B', email: 'l@b.com', senha: 'senha-forte-123', perfil: 'LEITURA' });
    leituraB = (await http.post('/api/auth/login').send({ email: 'l@b.com', senha: 'senha-forte-123' })).body.token;
    empresaB = (await como(B).get('/empresa')).body.id;
  });

  beforeEach(() => {
    claude.roteiro = [];
    claude.chamadas = 0;
  });

  afterAll(async () => {
    await owner.end();
    await app?.close();
  });

  it('empresa nova nasce com a franquia padrão; a NEXTAN tira o limite da própria empresa', async () => {
    expect((await como(B).get('/uso-ia/situacao')).body).toMatchObject({ franquia: 2, usadasFranquia: 0, saldoExtra: 0, bloqueado: false });
    const empresas = (await como(A).get('/uso-ia/plataforma/empresas')).body;
    const a = empresas.find((e: any) => e.razaoSocial === 'NEXTAN');
    expect((await como(A).patch(`/uso-ia/plataforma/empresas/${a.id}`, { iaFranquiaMensal: null })).body.franquia).toBeNull();
  });

  it('grava cada pergunta com as voltas, os tokens e o custo estimado', async () => {
    claude.roteiro = [[{ type: 'tool_use', id: 't1', name: 'resumo_financeiro', input: {} }], [{ type: 'text', text: 'Tudo em dia.' }]];
    expect((await perguntar(A, 'como estou?')).status).toBe(200);
    const { rows } = await owner.query(`select * from uso_ia`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ recurso: 'ASSISTENTE', modelo: 'claude-opus-5-5', chamadas: 2, tokens_entrada: 2000, tokens_saida: 400, tokens_cache_leitura: 1000, tokens_cache_escrita: 200, origem: 'LIVRE' });
    // 2000 x 4 + 400 x 20 + 1000 x 0,20 + 200 x 5 (cache gravado = 1,25 x entrada), por milhão de tokens.
    expect(Number(rows[0].custo_usd)).toBeCloseTo(0.0172, 6);
  });

  it('a NEXTAN vê o custo em dólar; o cliente vê só mensagens e tokens; LEITURA não abre a tela', async () => {
    const a = (await como(A).get('/uso-ia')).body;
    expect(a.plataforma).toBe(true);
    expect(a.total).toMatchObject({ mensagens: 1, tokens: 3600 });
    expect(a.total.custoUsd).toBeCloseTo(0.0172, 6);
    expect(a.porUsuario[0]).toMatchObject({ usuario: 'Admin A', mensagens: 1 });

    const b = (await como(B).get('/uso-ia')).body;
    expect(b.plataforma).toBe(false);
    expect(b.total).toEqual({ mensagens: 0, tokens: 0 }); // não enxerga o uso da NEXTAN
    expect(JSON.stringify(b)).not.toContain('custo');
    expect((await como(leituraB).get('/uso-ia')).status).toBe(403);
    expect((await como(leituraB).get('/uso-ia/situacao')).status).toBe(200);
  });

  it('só a NEXTAN mexe no plano de IA', async () => {
    expect((await como(B).get('/uso-ia/plataforma/empresas')).status).toBe(403);
    expect((await como(B).patch(`/uso-ia/plataforma/empresas/${empresaB}`, { iaFranquiaMensal: null })).status).toBe(403);
    expect((await como(B).post(`/uso-ia/plataforma/empresas/${empresaB}/pacote`, { mensagens: 100 })).status).toBe(403);
    // A tela "Dados da empresa" também não muda a franquia.
    await como(B).patch('/empresa', { iaFranquiaMensal: null, iaSaldoExtra: 999 });
    expect((await como(B).get('/uso-ia/situacao')).body).toMatchObject({ franquia: 2, saldoExtra: 0 });
  });

  it('trava com aviso claro quando a franquia acaba, sem chamar o Claude; o pacote extra libera', async () => {
    responde();
    responde();
    expect((await perguntar(B)).status).toBe(200);
    expect((await perguntar(B)).status).toBe(200);
    expect(claude.chamadas).toBe(2);

    const r = await perguntar(B);
    expect(r.status).toBe(402);
    expect(r.body.message).toContain('A franquia de IA da empresa acabou neste mês (2 de 2 mensagens)');
    expect(r.body.message).toContain('pacote extra');
    expect(claude.chamadas).toBe(2); // não gastou nada na Anthropic
    expect((await como(B).get('/uso-ia/situacao')).body).toMatchObject({ usadasFranquia: 2, bloqueado: true });

    expect((await como(A).post(`/uso-ia/plataforma/empresas/${empresaB}/pacote`, { mensagens: 1 })).body).toMatchObject({ saldoExtra: 1, bloqueado: false });
    responde();
    expect((await perguntar(B)).status).toBe(200);
    expect((await como(B).get('/uso-ia/situacao')).body).toMatchObject({ saldoExtra: 0, usadasExtra: 1, usadasMes: 3, bloqueado: true });
    expect((await perguntar(B)).status).toBe(402);

    const auditoria = await owner.query(`select depois from auditoria where entidade = 'plano_ia' and empresa_id = $1`, [empresaB]);
    expect(auditoria.rows.map((l) => l.depois.alteradoPor)).toEqual(['NEXTAN: Admin A']);
  });

  it('aumentar a franquia libera na hora; a lista da NEXTAN mostra o consumo de cada empresa', async () => {
    expect((await como(A).patch(`/uso-ia/plataforma/empresas/${empresaB}`, { iaFranquiaMensal: 500 })).body).toMatchObject({ franquia: 500, bloqueado: false });
    responde();
    expect((await perguntar(B)).status).toBe(200);
    const b = (await como(A).get('/uso-ia/plataforma/empresas')).body.find((e: any) => e.id === empresaB);
    expect(b).toMatchObject({ razaoSocial: 'Cliente B', franquia: 500, usadasFranquia: 3, usadasExtra: 1, usadasMes: 4 });
    expect(b.custoUsdMes).toBeGreaterThan(0);
  });

  it('conta também quando a conversa falha no meio (os tokens já foram gastos)', async () => {
    claude.roteiro = [[{ type: 'tool_use', id: 't1', name: 'resumo_financeiro', input: {} }], new Error('caiu a conexão')];
    expect((await perguntar(B)).status).toBe(503);
    const { rows } = await owner.query(`select chamadas, erro from uso_ia where empresa_id = $1 order by criado_em desc limit 1`, [empresaB]);
    expect(rows[0].chamadas).toBe(1);
    expect(rows[0].erro).toContain('Não foi possível falar com o assistente');
  });

  it('IA gratuita do servidor (modelo aberto) conta a mensagem, mas sem custo', () => {
    const m = new Medidor();
    m.somar(USO);
    expect(m.custoUsd('qwen3-vl:8b')).toBe(0);
    expect(m.custoUsd('claude-sonnet-5-5')).toBeCloseTo((1000 * 2 + 200 * 10 + 500 * 0.1 + 100 * 2.5) / 1e6, 9);
  });

  it('valida o pedido da NEXTAN em português', async () => {
    const r = await como(A).post(`/uso-ia/plataforma/empresas/${empresaB}/pacote`, { mensagens: 0 });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toContain('Informe quantas mensagens');
  });
});
