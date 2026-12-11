/** Módulos por empresa: a NEXTAN liga e desliga; rota de módulo desligado responde 403; a empresa só vê os seus. */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';
process.env.ROTINAS_DESLIGADAS = 'true';
process.env.PLATAFORMA_CNPJS = '11.222.333/0001-81';

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { rodarMigracoes } from '../src/db/migrate';

describe('ERP NEXTAN, módulos por empresa', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let A: string; // NEXTAN (plataforma)
  let B: string; // empresa cliente
  let empresaB: string;
  let owner: Pool;

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    patch: (url: string, corpo: object = {}) => http.patch(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });

  beforeAll(async () => {
    owner = new Pool({ connectionString: OWNER_URL });
    await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    await rodarMigracoes(OWNER_URL);
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = request(app.getHttpServer());
    A = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin A', email: 'a@a.com', senha: 'senha-forte-123' } })).body.token;
    B = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Cliente B', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } })).body.token;
    empresaB = (await como(B).get('/empresa')).body.id;
  });

  afterAll(async () => {
    await owner.end();
    await app?.close();
  });

  it('empresa nova nasce com todos os módulos ligados', async () => {
    const r = await como(B).get('/modulos').expect(200);
    expect(r.body.plataforma).toBe(false);
    expect(r.body.modulos.every((m: any) => m.ligado)).toBe(true);
    expect(r.body.modulos.find((m: any) => m.id === 'crm').emBreve).toBe(true);
    await como(B).get('/ordens-servico').expect(200);
  });

  it('só a NEXTAN vê e altera os módulos das empresas', async () => {
    await como(B).get('/modulos/plataforma/empresas').expect(403);
    await como(B).patch(`/modulos/plataforma/empresas/${empresaB}`, { modulo: 'os', ligado: false }).expect(403);
    const r = await como(A).get('/modulos').expect(200);
    expect(r.body.plataforma).toBe(true);
    const l = await como(A).get('/modulos/plataforma/empresas').expect(200);
    expect(l.body.map((e: any) => e.razaoSocial)).toEqual(['Cliente B', 'NEXTAN']);
  });

  it('módulo desligado some e a rota responde 403; religado volta com os dados', async () => {
    const post = (url: string, corpo: object) => http.post(`/api${url}`).set('Authorization', `Bearer ${B}`).send(corpo);
    const cliente = (await post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'Maria Cliente' }).expect(201)).body.id;
    await post('/ordens-servico', { clienteId: cliente, solicitacao: 'Instalar roteador' }).expect(201);
    await como(A).patch(`/modulos/plataforma/empresas/${empresaB}`, { modulo: 'os', ligado: false }).expect(200);
    const m = await como(B).get('/modulos').expect(200);
    expect(m.body.modulos.find((x: any) => x.id === 'os').ligado).toBe(false);
    const r = await como(B).get('/ordens-servico').expect(403);
    expect(r.body.message).toContain('Ordens de serviço');
    // A NEXTAN continua com o módulo dela ligado.
    await como(A).get('/ordens-servico').expect(200);
    await como(A).patch(`/modulos/plataforma/empresas/${empresaB}`, { modulo: 'os', ligado: true }).expect(200);
    const lista = await como(B).get('/ordens-servico').expect(200);
    expect(lista.body.total).toBe(1);
    const aud = await owner.query(`select count(*)::int as n from auditoria where entidade = 'modulos' and empresa_id = $1`, [empresaB]);
    expect(aud.rows[0].n).toBe(2);
  });

  it('recusa módulo que não existe', async () => {
    await como(A).patch(`/modulos/plataforma/empresas/${empresaB}`, { modulo: 'xyz', ligado: false }).expect(400);
  });
});
