/** Ordens de serviço: abertura, itens, fluxo de status, faturamento e permissões. */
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

describe('ERP NEXTAN, ordens de serviço', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let A: string;
  let B: string;
  let tecnico: string;
  let tokenTecnico: string;
  let cliente: string;
  let outroCliente: string;
  let contrato: string;
  let servico: string;
  let conta: string;
  let os1: any;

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
    tecnico = (await como(A).post('/usuarios', { nome: 'João Técnico', email: 'tec@a.com', senha: 'senha-forte-123', perfil: 'OPERACIONAL' })).body.id;
    tokenTecnico = (await http.post('/api/auth/login').send({ email: 'tec@a.com', senha: 'senha-forte-123' })).body.token;
    conta = (await como(A).post('/contas-bancarias', { nome: 'Banco', provedor: 'SIMULADO' })).body.id;
    cliente = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'Maria Cliente' })).body.id;
    outroCliente = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '11144477735', nome: 'José' })).body.id;
    contrato = (await como(A).post('/contratos', { clienteId: cliente, descricao: 'Suporte', dataInicio: '2026-01-01', diaVencimento: 10, itens: [{ descricao: 'Suporte', valorUnitario: 100 }] })).body.id;
    servico = (await como(A).post('/itens', { codigo: 'VIS', descricao: 'Visita técnica', tipo: 'SERVICO', preco: '150,00' })).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('o técnico abre OS com itens, numeração sequencial e total com desconto', async () => {
    const r = await como(tokenTecnico).post('/ordens-servico', {
      clienteId: cliente,
      contratoId: contrato,
      prioridade: 'ALTA',
      solicitacao: 'Impressora não imprime',
      tecnicoId: tecnico,
      previsao: '2026-12-10',
      desconto: '20,00',
      itens: [
        { itemId: servico, descricao: 'Visita técnica', valorUnitario: '150,00' },
        { descricao: 'Cabo USB', quantidade: 2, valorUnitario: '25,00' },
      ],
    });
    expect(r.status).toBe(201);
    os1 = r.body;
    expect(os1).toMatchObject({ numero: 1, status: 'ABERTA', subtotal: '200.00', total: '180.00', tecnico: { nome: 'João Técnico' } });
    expect(os1.itens).toHaveLength(2);
    const os2 = (await como(A).post('/ordens-servico', { clienteId: outroCliente, solicitacao: 'Instalar roteador' })).body;
    expect(os2.numero).toBe(2);
  });

  it('lista os técnicos só da empresa', async () => {
    expect((await como(tokenTecnico).get('/ordens-servico/tecnicos')).body.map((t: any) => t.nome)).toEqual(['Admin A', 'João Técnico']);
  });

  it('valida contrato do cliente e técnico da empresa', async () => {
    expect((await como(A).post('/ordens-servico', { clienteId: outroCliente, contratoId: contrato, solicitacao: 'Teste' })).status).toBe(400);
    const tecB = (await como(B).get('/usuarios')).body[0].id;
    expect((await como(A).post('/ordens-servico', { clienteId: cliente, tecnicoId: tecB, solicitacao: 'Teste' })).status).toBe(400);
  });

  it('segue o fluxo de status e registra histórico', async () => {
    expect((await como(tokenTecnico).post(`/ordens-servico/${os1.id}/status`, { status: 'EM_ANDAMENTO' })).body.status).toBe('EM_ANDAMENTO');
    const r = await como(tokenTecnico).patch(`/ordens-servico/${os1.id}`, { solucao: 'Trocado o cabo e reinstalado o driver' });
    expect(r.body.solucao).toContain('cabo');
    const c = await como(tokenTecnico).post(`/ordens-servico/${os1.id}/status`, { status: 'CONCLUIDA' });
    expect(c.body.status).toBe('CONCLUIDA');
    expect(c.body.concluidaEm).toBeTruthy();
    expect((await como(A).post(`/ordens-servico/${os1.id}/status`, { status: 'FATURADA' })).status).toBe(400);
    expect(c.body.historico.map((h: any) => h.acao)).toEqual(['CRIAR', 'ALTERAR', 'ALTERAR', 'ALTERAR']);
  });

  it('só o financeiro fatura; gera parcelas e emite o boleto', async () => {
    expect((await como(tokenTecnico).post(`/ordens-servico/${os1.id}/faturar`, { vencimento: '2026-12-15' })).status).toBe(403);
    const r = await como(A).post(`/ordens-servico/${os1.id}/faturar`, { vencimento: '2026-12-15', parcelas: 2, contaBancariaId: conta, emitirCobranca: true });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('FATURADA');
    expect(r.body.faturamento.map((l: any) => [l.descricao, l.valor, l.vencimento])).toEqual([
      ['OS 1 (1/2)', '90.00', '2026-12-15'],
      ['OS 1 (2/2)', '90.00', '2027-01-15'],
    ]);
    expect(r.body.cobrancas.every((c: any) => c.status === 'EMITIDA')).toBe(true);
    expect((await como(A).get(`/lancamentos?tipo=RECEBER&pessoaId=${cliente}`)).body.dados.filter((l: any) => l.origem === 'OS')).toHaveLength(2);
    // Faturada não muda mais nem fatura de novo.
    expect((await como(A).patch(`/ordens-servico/${os1.id}`, { desconto: '0' })).status).toBe(400);
    expect((await como(A).post(`/ordens-servico/${os1.id}/faturar`, { vencimento: '2026-12-15' })).status).toBe(400);
  });

  it('não fatura OS aberta ou sem valor', async () => {
    const os2 = (await como(A).get('/ordens-servico?busca=roteador')).body.dados[0];
    expect((await como(A).post(`/ordens-servico/${os2.id}/faturar`, { vencimento: '2026-12-15' })).status).toBe(400);
    await como(A).post(`/ordens-servico/${os2.id}/status`, { status: 'CONCLUIDA' });
    const r = await como(A).post(`/ordens-servico/${os2.id}/faturar`, { vencimento: '2026-12-15' });
    expect(r.status).toBe(400);
    expect(r.body.message).toContain('sem valor');
  });

  it('lista por status e busca por número ou cliente', async () => {
    expect((await como(A).get('/ordens-servico?status=FATURADA')).body.total).toBe(1);
    expect((await como(A).get('/ordens-servico?status=EM_ABERTO')).body.total).toBe(0);
    expect((await como(A).get('/ordens-servico?busca=2')).body.dados[0].numero).toBe(2);
    expect((await como(A).get('/ordens-servico?busca=Maria')).body.dados[0].total).toBe('180.00');
  });

  it('leitura não cria e outra empresa não vê', async () => {
    await como(A).post('/usuarios', { nome: 'Leitor', email: 'l@a.com', senha: 'senha-forte-123', perfil: 'LEITURA' });
    const L = (await http.post('/api/auth/login').send({ email: 'l@a.com', senha: 'senha-forte-123' })).body.token;
    expect((await como(L).post('/ordens-servico', { clienteId: cliente, solicitacao: 'Teste' })).status).toBe(403);
    expect((await como(B).get('/ordens-servico')).body.total).toBe(0);
    expect((await como(B).get(`/ordens-servico/${os1.id}`)).status).toBe(404);
    expect((await como(B).post(`/ordens-servico/${os1.id}/status`, { status: 'CANCELADA' })).status).toBe(404);
    expect((await como(B).post('/ordens-servico', { clienteId: cliente, solicitacao: 'Teste' })).status).toBe(400);
  });
});
