/** Relatórios: resumo do painel, fluxo de caixa, inadimplência e agrupamentos. */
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
import { hoje, inicioDoMes, somarDias } from '../src/common/datas';
import { rodarMigracoes } from '../src/db/migrate';

describe('ERP NEXTAN, relatórios', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let A: string;
  let B: string;
  let maria: string;
  let jose: string;
  let fornecedor: string;
  const h = hoje();

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });
  const lancar = async (tipo: string, pessoaId: string, valor: number, vencimento: string, categoria?: string) =>
    (await como(A).post('/lancamentos', { tipo, pessoaId, descricao: `${tipo} ${valor}`, valor, vencimento, categoria })).body;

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
    maria = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'Maria' })).body.id;
    jose = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '11144477735', nome: 'José' })).body.id;
    fornecedor = (await como(A).post('/pessoas', { tipoPessoa: 'PJ', documento: '11222333000181', nome: 'Imobiliária', ehCliente: false, ehFornecedor: true })).body.id;

    // A receber: Maria deve 100 (10 dias) e 200 (45 dias); José deve 50 (100 dias); 300 a vencer em 3 dias; 400 recebido hoje.
    await lancar('RECEBER', maria, 100, somarDias(h, -10), 'Contratos');
    await lancar('RECEBER', maria, 200, somarDias(h, -45), 'Contratos');
    await lancar('RECEBER', jose, 50, somarDias(h, -100), 'Serviços avulsos');
    await lancar('RECEBER', jose, 300, somarDias(h, 3), 'Serviços avulsos');
    const pago = await lancar('RECEBER', maria, 400, h, 'Vendas');
    await como(A).post(`/lancamentos/${pago.id}/baixa`, { pagoEm: h });
    const cancelado = await lancar('RECEBER', maria, 999, somarDias(h, -5), 'Contratos');
    await como(A).post(`/lancamentos/${cancelado.id}/cancelar`);
    // A pagar: aluguel 150 a vencer em 5 dias, 80 pago hoje.
    await lancar('PAGAR', fornecedor, 150, somarDias(h, 5), 'Aluguel');
    const conta = await lancar('PAGAR', fornecedor, 80, h, 'Energia');
    await como(A).post(`/lancamentos/${conta.id}/baixa`, { pagoEm: h });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('resumo do painel soma aberto, vencido, próximos 7 dias e realizado no mês', async () => {
    const r = (await como(A).get('/relatorios/resumo')).body;
    expect(r.receber.aberto).toBe('650.00');
    expect(r.receber.vencido).toBe('350.00');
    expect(r.receber.qtdeVencidos).toBe(3);
    expect(r.receber.proximos7).toBe('300.00');
    expect(r.receber.realizadoMes).toBe('400.00');
    expect(r.pagar.aberto).toBe('150.00');
    expect(r.pagar.proximos7).toBe('150.00');
    expect(r.pagar.realizadoMes).toBe('80.00');
    expect(r.resultadoMes).toBe('320.00');
    expect(r.inadimplentes).toBe(2);
  });

  it('inadimplência por cliente e por faixa de atraso, sem contar cancelados', async () => {
    const r = (await como(A).get('/relatorios/inadimplencia')).body;
    expect(r.total).toBe('350.00');
    expect(r.faixas.map((f: any) => f.valor)).toEqual(['100.00', '200.00', '0.00', '50.00']);
    expect(r.clientes.map((c: any) => [c.nome, c.total, c.qtde])).toEqual([
      ['Maria', '300.00', 2],
      ['José', '50.00', 1],
    ]);
    expect(r.clientes[1].diasAtraso).toBe(100);
    expect(r.percentualDaCarteira).toBe('53.8');
  });

  it('fluxo de caixa separa realizado, previsto e atrasado, com saldo acumulado', async () => {
    const r = (await como(A).get(`/relatorios/fluxo-caixa?de=${somarDias(h, -120)}&ate=${somarDias(h, 30)}&agrupar=dia`)).body;
    const dia = (d: string) => r.periodos.find((p: any) => p.periodo === d);
    expect(dia(h)).toMatchObject({ entradasRealizadas: '400.00', saidasRealizadas: '80.00', saldo: '320.00' });
    expect(dia(somarDias(h, 3)).entradasPrevistas).toBe('300.00');
    expect(dia(somarDias(h, 5)).saidasPrevistas).toBe('150.00');
    // Vencidos em aberto não entram no previsto; ficam em "atrasados".
    expect(dia(somarDias(h, -10))).toBeUndefined();
    expect(r.atrasados).toEqual({ receber: '350.00', pagar: '0.00' });
    expect(r.periodos.at(-1).saldoAcumulado).toBe('470.00');
    expect((await como(A).get(`/relatorios/fluxo-caixa?de=${h}&ate=${somarDias(h, -1)}`)).status).toBe(400);
  });

  it('agrupa a receber por categoria, por cliente e por mês', async () => {
    const de = somarDias(h, -120);
    const ate = somarDias(h, 30);
    const cat = (await como(A).get(`/relatorios/agrupado?tipo=RECEBER&por=categoria&de=${de}&ate=${ate}`)).body;
    expect(cat.total).toBe('1050.00');
    expect(cat.grupos.map((g: any) => [g.grupo, g.total])).toEqual([
      ['Vendas', '400.00'],
      ['Serviços avulsos', '350.00'],
      ['Contratos', '300.00'],
    ]);
    expect(cat.grupos[0].percentual).toBe('38.1');
    const venc = (await como(A).get(`/relatorios/agrupado?tipo=RECEBER&por=pessoa&situacao=VENCIDO&de=${de}&ate=${ate}`)).body;
    expect(venc.grupos.map((g: any) => g.grupo)).toEqual(['Maria', 'José']);
    const pagos = (await como(A).get(`/relatorios/agrupado?tipo=PAGAR&por=mes&situacao=PAGO&de=${inicioDoMes(h)}&ate=${ate}`)).body;
    expect(pagos.grupos).toEqual([expect.objectContaining({ grupo: h.slice(0, 7), total: '80.00', pago: '80.00' })]);
  });

  it('isola os números entre empresas', async () => {
    const r = (await como(B).get('/relatorios/resumo')).body;
    expect(r.receber.aberto).toBe('0.00');
    expect((await como(B).get('/relatorios/inadimplencia')).body.clientes).toEqual([]);
  });
});
