/**
 * Reajuste anual por índice (IPCA, IGP-M), percentual fixo ou digitado.
 * Os índices são gravados direto na tabela; o Banco Central não é chamado.
 */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';
process.env.ROTINAS_DESLIGADAS = 'true';
process.env.BCB_URL = 'http://127.0.0.1:9/sem-rede';

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { rodarMigracoes } from '../src/db/migrate';

describe('ERP NEXTAN, reajuste de contratos', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let A: string;
  let B: string;
  let cliente: string;
  let ipca: any;
  let igpm: any;
  let fixo: any;

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });
  const contrato = (indiceReajuste: string, extra: object = {}) =>
    como(A).post('/contratos', {
      clienteId: cliente,
      descricao: `Contrato ${indiceReajuste}`,
      dataInicio: '2026-01-01',
      diaVencimento: 10,
      indiceReajuste,
      itens: [{ descricao: 'Suporte', valorUnitario: '300,00' }],
      ...extra,
    });

  beforeAll(async () => {
    const owner = new Pool({ connectionString: OWNER_URL });
    await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    await owner.end();
    await rodarMigracoes(OWNER_URL);

    // IPCA de dez/2025 a nov/2026 (dezembro de 2026 ainda "não saiu"), 0,40% ao mês.
    // IGP-M negativo no mesmo período.
    const seed = new Pool({ connectionString: OWNER_URL });
    for (let i = 0; i < 12; i++) {
      const d = new Date(Date.UTC(2025, 11 + i, 1)).toISOString().slice(0, 10);
      await seed.query('insert into indices_mensais (indice, mes, percentual) values ($1, $2, $3), ($4, $2, $5)', ['IPCA', d, '0.40', 'IGPM', '-0.30']);
    }
    await seed.end();

    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = request(app.getHttpServer());

    A = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin A', email: 'a@a.com', senha: 'senha-forte-123' } })).body.token;
    B = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Outra', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } })).body.token;
    await como(A).post('/contas-bancarias', { nome: 'Banco', provedor: 'SIMULADO' });
    cliente = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'Cliente' })).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('mostra a prévia com o IPCA acumulado dos 12 meses publicados', async () => {
    ipca = (await contrato('IPCA')).body;
    expect(ipca.proximoReajuste).toBe('2027-01-01');
    const r = await como(A).get(`/contratos/${ipca.id}/reajuste`);
    expect(r.status).toBe(200);
    expect(r.body.valorAtual).toBe('300.00');
    expect(r.body.previa).toMatchObject({ pronto: true, origem: 'IPCA', percentual: '4.9070', periodoInicio: '2025-12-01', periodoFim: '2026-11-01', valorNovo: '314.72' });
  });

  it('a rotina reajusta no aniversário e corrige a parcela ainda sem boleto', async () => {
    const antes = await como(A).post('/rotinas/cobranca', { hoje: '2026-12-20' });
    expect(antes.body.reajustados).toBe(0);

    const r = await como(A).post('/rotinas/cobranca', { hoje: '2027-01-02' });
    expect(r.body.reajustados).toBe(1);

    const contratoDepois = (await como(A).get(`/contratos/${ipca.id}`)).body;
    expect(contratoDepois.valor).toBe('314.72');
    expect(contratoDepois.proximoReajuste).toBe('2028-01-01');

    const parcelas = (await como(A).get(`/lancamentos?contratoId=${ipca.id}&porPagina=50`)).body.dados;
    const jan = parcelas.find((l: any) => l.competencia === '2027-01-01');
    expect(jan.valor).toBe('314.72');
    expect(jan.cobranca.status).toBe('EMITIDA'); // emitido já com o valor novo
    expect(parcelas.find((l: any) => l.competencia === '2026-12-01').valor).toBe('300.00');

    const h = (await como(A).get(`/contratos/${ipca.id}/reajuste`)).body;
    expect(h.historico).toHaveLength(1);
    expect(h.historico[0]).toMatchObject({ origem: 'IPCA', percentual: '4.9070', valorAnterior: '300.00', valorNovo: '314.72', dataBase: '2027-01-01' });
    // O próximo (jan/2028) ainda não tem índice.
    expect(h.previa).toMatchObject({ pronto: false });
  });

  it('não aplica o próximo antes de o índice sair, mas aceita percentual digitado', async () => {
    const semIndice = await como(A).post(`/contratos/${ipca.id}/reajustar`);
    expect(semIndice.status).toBe(400);
    expect(semIndice.body.message).toContain('IPCA');

    expect((await como(A).post(`/contratos/${ipca.id}/reajustar`, { percentual: '150' })).status).toBe(400);
    const manual = await como(A).post(`/contratos/${ipca.id}/reajustar`, { percentual: '10' });
    expect(manual.status).toBe(201);
    expect(manual.body).toMatchObject({ origem: 'MANUAL', percentual: '10.0000', valorAnterior: '314.72', valorNovo: '346.19' });
  });

  it('IGP-M negativo não reduz o preço', async () => {
    igpm = (await contrato('IGPM')).body;
    const p = (await como(A).get(`/contratos/${igpm.id}/reajuste`)).body.previa;
    expect(Number(p.percentualIndice)).toBeLessThan(0);
    expect(p.percentual).toBe('0.0000');
    expect(p.valorNovo).toBe('300.00');
  });

  it('percentual fixo', async () => {
    fixo = (await contrato('FIXO', { percentualFixo: '5' })).body;
    const r = await como(A).post(`/contratos/${fixo.id}/reajustar`);
    expect(r.body).toMatchObject({ origem: 'FIXO', valorNovo: '315.00' });
  });

  it('isola entre empresas e registra auditoria', async () => {
    expect((await como(B).get(`/contratos/${ipca.id}/reajuste`)).status).toBe(404);
    expect((await como(B).post(`/contratos/${ipca.id}/reajustar`, { percentual: '1' })).status).toBe(404);
    const aud = (await como(A).get('/auditoria?entidade=contrato')).body;
    expect(aud.filter((a: any) => a.acao === 'REAJUSTAR')).toHaveLength(3);
  });
});
