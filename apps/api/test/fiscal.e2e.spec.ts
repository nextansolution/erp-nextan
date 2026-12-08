/**
 * Cadastro fiscal de produtos: perfis fiscais sugeridos pelo regime, campos do
 * produto (NCM, CEST, GTIN), busca de NCM e sugestão com IA.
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
import { CLIENTE_ANTHROPIC } from '../src/assistente/assistente.service';
import { rodarMigracoes } from '../src/db/migrate';
import { buscarNaTabela, montarTabela, NcmService } from '../src/fiscal/ncm.service';
import { gtinValido } from '../src/itens/itens.schemas';

const SISCOMEX = [
  { Codigo: '84', Descricao: 'Reatores nucleares, caldeiras, máquinas e aparelhos.' },
  { Codigo: '84.71', Descricao: 'Máquinas automáticas para processamento de dados e suas unidades:' },
  { Codigo: '8471.30', Descricao: '- Máquinas automáticas para processamento de dados, portáteis, de peso não superior a 10 kg' },
  { Codigo: '8471.30.12', Descricao: '-- Notebook com tela de área superior a 140 cm2' },
  { Codigo: '8471.30.19', Descricao: '-- Outras' },
  { Codigo: '33.05', Descricao: 'Preparações capilares.' },
  { Codigo: '3305.10.00', Descricao: '- Xampus' },
  { Codigo: '3305.90.00', Descricao: '- Outras', Data_Fim: '31/12/2020' },
];

describe('Fiscal de produtos', () => {
  it('monta a descrição completa do NCM e busca pelo nome, sem acento', () => {
    const t = montarTabela(SISCOMEX);
    expect(t.map((n) => n.codigo)).toEqual(['33051000', '84713012', '84713019']); // 3305.90.00 venceu
    expect(t.find((n) => n.codigo === '84713019')!.completa).toContain('portáteis');
    expect(buscarNaTabela(t, 'notebook').map((n) => n.codigo)).toEqual(['84713012']);
    expect(buscarNaTabela(t, 'MAQUINAS portateis').map((n) => n.codigo)).toEqual(['84713012', '84713019']);
    expect(buscarNaTabela(t, '8471').length).toBe(2);
    expect(buscarNaTabela(t, 'xampu').map((n) => n.codigo)).toEqual(['33051000']);
  });

  it('confere o dígito do código de barras', () => {
    expect(gtinValido('4006381333931')).toBe(true);
    expect(gtinValido('4006381333932')).toBe(false);
  });

  describe('API', () => {
    let app: INestApplication;
    let http: ReturnType<typeof request>;
    let A: string;
    let operacional: string;
    let pedidoClaude: any;
    const claude = {
      messages: {
        create: async (p: any) => {
          pedidoClaude = p;
          return {
            content: [
              {
                type: 'tool_use',
                id: 't1',
                name: 'sugerir_fiscal',
                input: {
                  ncm: [
                    { codigo: '8471.30.12', motivo: 'Notebook portátil' },
                    { codigo: '99999999', motivo: 'inventado' },
                  ],
                  cest: null,
                  cClassTrib: { codigo: '000001', motivo: 'Regra geral' },
                  codigoServico: null,
                  nbs: null,
                  aviso: 'Confira com o contador.',
                },
              },
            ],
          };
        },
      },
    };
    const como = (token: string) => ({
      get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
      post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
      patch: (url: string, corpo: object) => http.patch(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    });

    beforeAll(async () => {
      const owner = new Pool({ connectionString: OWNER_URL });
      await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
      await owner.end();
      await rodarMigracoes(OWNER_URL);
      const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CLIENTE_ANTHROPIC).useValue(claude).compile();
      app = mod.createNestApplication();
      app.setGlobalPrefix('api');
      await app.init();
      app.get(NcmService).baixarSiscomex = async () => SISCOMEX;
      http = request(app.getHttpServer());
      A = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin A', email: 'a@a.com', senha: 'senha-forte-123' } })).body.token;
      await como(A).post('/usuarios', { nome: 'Técnico', email: 't@a.com', senha: 'senha-forte-123', perfil: 'OPERACIONAL' });
      operacional = (await http.post('/api/auth/login').send({ email: 't@a.com', senha: 'senha-forte-123' })).body.token;
    });
    afterAll(async () => {
      await app?.close();
    });

    it('sem regime, não inventa perfil; o produto fica sem perfil', async () => {
      const r = (await como(A).get('/perfis-fiscais')).body;
      expect(r).toEqual({ regime: null, perfis: [] });
      const i = (await como(A).post('/itens', { codigo: 'P0', descricao: 'Cabo HDMI', tipo: 'PRODUTO', preco: 10 })).body;
      expect(i.perfilFiscalId).toBeNull();
    });

    it('com o regime, cria os perfis sugeridos e o produto novo já entra com o padrão', async () => {
      expect((await como(A).patch('/empresa', { regimeTributario: 'SIMPLES' })).status).toBe(200);
      const { perfis } = (await como(A).get('/perfis-fiscais')).body;
      expect(perfis.length).toBe(4);
      const revenda = perfis.find((p: any) => p.nome === 'Revenda de mercadoria');
      expect(revenda).toMatchObject({ tipo: 'PRODUTO', padrao: true, icmsCst: '102', cfopEstadual: '5102', cClassTrib: '000001', ibsCbsCst: '000', conferido: false });
      const servico = perfis.find((p: any) => p.tipo === 'SERVICO');

      const p = await como(operacional).post('/itens', { codigo: 'P1', descricao: 'Notebook', tipo: 'PRODUTO', preco: '3.500,00', ncm: '8471.30.12', gtin: '4006381333931' });
      expect(p.status).toBe(201);
      expect(p.body).toMatchObject({ perfilFiscalId: revenda.id, ncm: '84713012', gtin: '4006381333931' });
      const s = (await como(operacional).post('/itens', { codigo: 'S1', descricao: 'Formatação', tipo: 'SERVICO', preco: 120 })).body;
      expect(s.perfilFiscalId).toBe(servico.id);

      // Trocar o tipo pega o perfil padrão do novo tipo.
      expect((await como(A).patch(`/itens/${s.id}`, { tipo: 'PRODUTO' })).body.perfilFiscalId).toBe(revenda.id);
      // Perfil de serviço num produto não pode.
      expect((await como(A).patch(`/itens/${p.body.id}`, { perfilFiscalId: servico.id })).status).toBe(400);
    });

    it('valida código de barras, CEST e o ICMS conforme o regime', async () => {
      expect((await como(A).post('/itens', { codigo: 'P2', descricao: 'Xa', tipo: 'PRODUTO', preco: 1, gtin: '4006381333932' })).status).toBe(400);
      expect((await como(A).post('/itens', { codigo: 'P2', descricao: 'Xa', tipo: 'PRODUTO', preco: 1, cest: '123' })).status).toBe(400);
      const { perfis } = (await como(A).get('/perfis-fiscais')).body;
      const revenda = perfis.find((p: any) => p.nome === 'Revenda de mercadoria');
      const r = await como(A).patch(`/perfis-fiscais/${revenda.id}`, { icmsCst: '00' });
      expect(r.status).toBe(400);
      expect(r.body.message).toContain('CSOSN');
      // A classificação da reforma define o CST do IBS/CBS.
      const ok = await como(A).patch(`/perfis-fiscais/${revenda.id}`, { cClassTrib: '200034', conferido: true });
      expect(ok.body).toMatchObject({ cClassTrib: '200034', ibsCbsCst: '200', conferido: true });
      expect((await como(operacional).patch(`/perfis-fiscais/${revenda.id}`, { nome: 'x' })).status).toBe(403);
    });

    it('só um perfil padrão por tipo', async () => {
      const novo = (await como(A).post('/perfis-fiscais', { nome: 'Importados', tipo: 'PRODUTO', origem: '2', padrao: true, icmsCst: '102', cClassTrib: '000001' })).body;
      expect(novo.ibsCbsCst).toBe('000');
      const { perfis } = (await como(A).get('/perfis-fiscais')).body;
      expect(perfis.filter((p: any) => p.tipo === 'PRODUTO' && p.padrao).map((p: any) => p.id)).toEqual([novo.id]);
    });

    it('busca NCM pelo nome', async () => {
      const r = (await como(A).get('/fiscal/ncm?busca=notebook')).body;
      expect(r.fonte).toBe('Siscomex');
      expect(r.resultados[0].codigo).toBe('84713012');
    });

    it('sugestão com IA confere o NCM na tabela oficial e não grava nada', async () => {
      const r = (await como(operacional).post('/fiscal/sugerir', { descricao: 'Notebook Dell 15 polegadas', tipo: 'PRODUTO' })).body;
      expect(r.ncm.map((n: any) => n.codigo)).toEqual(['84713012']); // o inventado saiu
      expect(r.ncm[0].conferido).toBe(true);
      expect(r.cClassTrib.codigo).toBe('000001');
      expect(pedidoClaude.messages[0].content).toContain('Simples Nacional');
    });
  });
});
