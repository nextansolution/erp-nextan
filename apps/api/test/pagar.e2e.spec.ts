/** Contas a pagar: fornecedor, parcelamento, edição, pagamento e isolamento. */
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
import { rodarMigracoes } from '../src/db/migrate';
import { dividir } from '../src/financeiro/lancamentos.controller';

describe('ERP NEXTAN, contas a pagar', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let A: string;
  let B: string;
  let fornecedor: string;
  let soCliente: string;
  let conta: string;
  let aluguel: any;
  let notebook: any;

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
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = request(app.getHttpServer());
    A = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin A', email: 'a@a.com', senha: 'senha-forte-123' } })).body.token;
    B = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Outra', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } })).body.token;
    conta = (await como(A).post('/contas-bancarias', { nome: 'Cora', provedor: 'MANUAL' })).body.id;
    fornecedor = (await como(A).post('/pessoas', { tipoPessoa: 'PJ', documento: '11444777000161', nome: 'Imobiliária Centro', ehCliente: false, ehFornecedor: true })).body.id;
    soCliente = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'Só Cliente' })).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('divide o total sem perder centavos', () => {
    expect(dividir('100.00', 3)).toEqual(['33.34', '33.33', '33.33']);
    expect(dividir('1200.00', 12).every((v) => v === '100.00')).toBe(true);
  });

  it('lança conta à vista com código de barras e exige fornecedor', async () => {
    const r = await como(A).post('/lancamentos', {
      tipo: 'PAGAR',
      pessoaId: fornecedor,
      descricao: 'Aluguel dezembro',
      categoria: 'Aluguel',
      valor: '2.500,00',
      vencimento: '2026-12-31',
      documento: 'NF 123',
      codigoBarras: '23793.38128 60000.000003 00000.000400 1 84340000250000',
    });
    expect(r.status).toBe(201);
    aluguel = r.body;
    expect(aluguel.valor).toBe('2500.00');
    expect(aluguel.codigoBarras).toBe('23793381286000000000300000000400184340000250000');
    expect(aluguel.parcelas).toHaveLength(1);

    const errado = await como(A).post('/lancamentos', { tipo: 'PAGAR', pessoaId: soCliente, descricao: 'Teste', valor: 10, vencimento: '2026-12-31' });
    expect(errado.status).toBe(400);
    expect(errado.body.message).toContain('fornecedor');
  });

  it('parcela uma compra pelo total, mantendo o dia 31', async () => {
    const r = await como(A).post('/lancamentos', {
      tipo: 'PAGAR',
      pessoaId: fornecedor,
      descricao: 'Notebook',
      categoria: 'Equipamentos',
      valor: '1000,00',
      modoValor: 'TOTAL',
      parcelas: 3,
      vencimento: '2027-01-31',
      contaBancariaId: conta,
    });
    expect(r.status).toBe(201);
    notebook = r.body.parcelas;
    expect(notebook.map((l: any) => [l.descricao, l.valor, l.vencimento])).toEqual([
      ['Notebook (1/3)', '333.34', '2027-01-31'],
      ['Notebook (2/3)', '333.33', '2027-02-28'],
      ['Notebook (3/3)', '333.33', '2027-03-31'],
    ]);
    expect(new Set(notebook.map((l: any) => l.grupoId)).size).toBe(1);
    expect((await como(A).post('/lancamentos', { tipo: 'PAGAR', pessoaId: fornecedor, descricao: 'X', valor: 1, vencimento: '2027-01-01', parcelas: 61 })).status).toBe(400);
  });

  it('lista, busca e soma as contas a pagar', async () => {
    const todas = (await como(A).get('/lancamentos?tipo=PAGAR&status=ABERTO')).body;
    expect(todas.total).toBe(4);
    expect(todas.soma).toBe('3500.00');
    expect((await como(A).get('/lancamentos?tipo=PAGAR&busca=imobili')).body.total).toBe(4);
    expect((await como(A).get('/lancamentos?tipo=PAGAR&busca=NF 123')).body.total).toBe(1);
    expect((await como(A).get('/lancamentos?tipo=PAGAR&categoria=Equipamentos')).body.total).toBe(3);
    expect((await como(A).get('/lancamentos/categorias?tipo=PAGAR')).body).toEqual(['Aluguel', 'Equipamentos']);
    expect((await como(A).get('/lancamentos?tipo=RECEBER')).body.total).toBe(0);
  });

  it('corrige uma conta em aberto', async () => {
    const r = await como(A).patch(`/lancamentos/${aluguel.id}`, { valor: '2600', vencimento: '2027-01-05', observacoes: 'reajustado' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ valor: '2600.00', vencimento: '2027-01-05', observacoes: 'reajustado', categoria: 'Aluguel' });
  });

  it('paga informando a conta de saída e não deixa alterar depois', async () => {
    const r = await como(A).post(`/lancamentos/${aluguel.id}/baixa`, { pagoEm: '2027-01-04', valorPago: '2610,50', contaBancariaId: conta });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'PAGO', valorPago: '2610.50', pagoEm: '2027-01-04', contaBancariaId: conta });
    expect((await como(A).patch(`/lancamentos/${aluguel.id}`, { valor: '1' })).status).toBe(400);
    expect((await como(A).get('/lancamentos?tipo=PAGAR&status=PAGO')).body.total).toBe(1);
  });

  it('isola entre empresas', async () => {
    expect((await como(B).get('/lancamentos?tipo=PAGAR')).body.total).toBe(0);
    expect((await como(B).patch(`/lancamentos/${notebook[0].id}`, { descricao: 'Invadido' })).status).toBe(404);
    expect((await como(B).post(`/lancamentos/${notebook[0].id}/baixa`, {})).status).toBe(400);
    expect((await como(B).post('/lancamentos', { tipo: 'PAGAR', pessoaId: fornecedor, descricao: 'X', valor: 1, vencimento: '2027-01-01' })).status).toBe(400);
    expect((await como(B).get('/lancamentos/categorias?tipo=PAGAR')).body).toEqual([]);
  });
});
