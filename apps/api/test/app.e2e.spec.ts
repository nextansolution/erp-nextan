/**
 * Testes ponta a ponta da Fase 1, contra um Postgres real (banco erp_nextan_test).
 * Variáveis: TEST_MIGRATION_DATABASE_URL (dono) e TEST_DATABASE_URL (papel erp_app).
 */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { rodarMigracoes } from '../src/db/migrate';

/** Gera um CNPJ válido a partir de 12 dígitos base. */
function gerarCnpj(base: string) {
  const dv = (b: string) => {
    const pesos = b.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const r = b.split('').reduce((s, d, i) => s + Number(d) * pesos[i], 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = dv(base);
  return base + d1 + dv(base + d1);
}

describe('ERP NEXTAN, Fase 1', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let tokenA: string;
  let tokenB: string;
  let clienteA: string;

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
  });

  afterAll(async () => {
    await app?.close();
  });

  const cadastrar = (cnpj: string, email: string) =>
    http.post('/api/auth/cadastro').send({
      empresa: { razaoSocial: `Empresa ${cnpj}`, cnpj },
      admin: { nome: 'Admin', email, senha: 'senha-forte-123' },
    });

  it('cadastra duas empresas e faz login', async () => {
    const a = await cadastrar(gerarCnpj('112223330001'), 'admin@a.com.br');
    expect(a.status).toBe(201);
    tokenA = a.body.token;

    const b = await cadastrar(gerarCnpj('998887770001'), 'admin@b.com.br');
    expect(b.status).toBe(201);
    tokenB = b.body.token;

    const login = await http.post('/api/auth/login').send({ email: 'ADMIN@a.com.br', senha: 'senha-forte-123' });
    expect(login.status).toBe(200);
    expect(login.body.usuario.perfil).toBe('ADMIN');

    const errado = await http.post('/api/auth/login').send({ email: 'admin@a.com.br', senha: 'errada' });
    expect(errado.status).toBe(401);
  });

  it('recusa CNPJ inválido e e-mail repetido no cadastro', async () => {
    expect((await cadastrar('11111111111111', 'x@x.com.br')).status).toBe(400);
    expect((await cadastrar(gerarCnpj('556667770001'), 'admin@a.com.br')).status).toBe(409);
  });

  it('exige login nas rotas protegidas', async () => {
    expect((await http.get('/api/pessoas')).status).toBe(401);
    expect((await http.get('/api/saude')).status).toBe(200);
  });

  it('cria cliente, valida documento e impede duplicado', async () => {
    const ok = await http
      .post('/api/pessoas')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ tipoPessoa: 'PF', documento: '529.982.247-25', nome: 'Maria Cliente', whatsapp: '(11) 98888-7777', whatsappOptin: true });
    expect(ok.status).toBe(201);
    expect(ok.body.documento).toBe('52998224725');
    expect(ok.body.whatsappOptinEm).toBeTruthy();
    clienteA = ok.body.id;

    const invalido = await http
      .post('/api/pessoas')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ tipoPessoa: 'PF', documento: '123.456.789-00', nome: 'X' });
    expect(invalido.status).toBe(400);

    const dup = await http
      .post('/api/pessoas')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ tipoPessoa: 'PF', documento: '52998224725', nome: 'Outra' });
    expect(dup.status).toBe(409);
  });

  it('o mesmo CPF pode existir em outra empresa', async () => {
    const r = await http
      .post('/api/pessoas')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ tipoPessoa: 'PF', documento: '52998224725', nome: 'Maria na empresa B' });
    expect(r.status).toBe(201);
  });

  it('isola os dados entre empresas', async () => {
    const listaB = await http.get('/api/pessoas?busca=Maria Cliente').set('Authorization', `Bearer ${tokenB}`);
    expect(listaB.body.total).toBe(0);
    expect((await http.get(`/api/pessoas/${clienteA}`).set('Authorization', `Bearer ${tokenB}`)).status).toBe(404);
    const patch = await http.patch(`/api/pessoas/${clienteA}`).set('Authorization', `Bearer ${tokenB}`).send({ nome: 'Invadido' });
    expect(patch.status).toBe(404);

    const listaA = await http.get('/api/pessoas?papel=cliente&busca=529982').set('Authorization', `Bearer ${tokenA}`);
    expect(listaA.body.total).toBe(1);
    expect(listaA.body.dados[0].nome).toBe('Maria Cliente');
  });

  it('o banco não devolve nada sem empresa definida (RLS)', async () => {
    const pool = new Pool({ connectionString: APP_URL });
    const r = await pool.query('select count(*)::int as n from pessoas');
    await pool.end();
    expect(r.rows[0].n).toBe(0);
  });

  it('cadastra produtos e serviços com preço em formato brasileiro', async () => {
    const r = await http
      .post('/api/itens')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ codigo: 'SUP-01', descricao: 'Suporte mensal', tipo: 'SERVICO', preco: '1.234,56', codigoServico: '1.07' });
    expect(r.status).toBe(201);
    expect(r.body.preco).toBe('1234.56');

    const del = await http.delete(`/api/itens/${r.body.id}`).set('Authorization', `Bearer ${tokenA}`);
    expect(del.body.ativo).toBe(false);
    const lista = await http.get('/api/itens').set('Authorization', `Bearer ${tokenA}`);
    expect(lista.body.total).toBe(0);
  });

  it('respeita os perfis de acesso', async () => {
    const novo = await http
      .post('/api/usuarios')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ nome: 'Só Leitura', email: 'leitura@a.com.br', senha: 'senha-forte-123', perfil: 'LEITURA' });
    expect(novo.status).toBe(201);
    expect(novo.body.senhaHash).toBeUndefined();

    const login = await http.post('/api/auth/login').send({ email: 'leitura@a.com.br', senha: 'senha-forte-123' });
    const tokenLeitura = login.body.token;
    expect((await http.get('/api/pessoas').set('Authorization', `Bearer ${tokenLeitura}`)).status).toBe(200);
    const criar = await http
      .post('/api/pessoas')
      .set('Authorization', `Bearer ${tokenLeitura}`)
      .send({ tipoPessoa: 'PF', documento: '11144477735', nome: 'Teste' });
    expect(criar.status).toBe(403);
    expect((await http.get('/api/usuarios').set('Authorization', `Bearer ${tokenLeitura}`)).status).toBe(403);
  });

  it('não deixa a empresa sem administrador', async () => {
    const lista = await http.get('/api/usuarios').set('Authorization', `Bearer ${tokenA}`);
    const admin = lista.body.find((u: any) => u.perfil === 'ADMIN');
    const r = await http.patch(`/api/usuarios/${admin.id}`).set('Authorization', `Bearer ${tokenA}`).send({ ativo: false });
    expect(r.status).toBe(400);
  });

  it('registra auditoria sem expor senha', async () => {
    const r = await http.get('/api/auditoria?entidade=pessoa').set('Authorization', `Bearer ${tokenA}`);
    expect(r.status).toBe(200);
    expect(r.body.some((a: any) => a.acao === 'CRIAR' && a.entidadeId === clienteA)).toBe(true);
    const u = await http.get('/api/auditoria?entidade=usuario').set('Authorization', `Bearer ${tokenA}`);
    expect(JSON.stringify(u.body)).not.toContain('senhaHash');
  });
});
