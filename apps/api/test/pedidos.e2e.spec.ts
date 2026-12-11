/** Pedidos de venda: orçamento, aprovação, faturamento, permissões e isolamento. */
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

describe('ERP NEXTAN, pedidos de venda', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let A: string;
  let B: string;
  let tokenOper: string;
  let tokenLeitura: string;
  let cliente: string;
  let fornecedor: string;
  let produto: string;
  let conta: string;
  let p1: any;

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
    await como(A).post('/usuarios', { nome: 'Vendedor', email: 'ven@a.com', senha: 'senha-forte-123', perfil: 'OPERACIONAL' });
    await como(A).post('/usuarios', { nome: 'Leitor', email: 'ler@a.com', senha: 'senha-forte-123', perfil: 'LEITURA' });
    tokenOper = (await http.post('/api/auth/login').send({ email: 'ven@a.com', senha: 'senha-forte-123' })).body.token;
    tokenLeitura = (await http.post('/api/auth/login').send({ email: 'ler@a.com', senha: 'senha-forte-123' })).body.token;
    conta = (await como(A).post('/contas-bancarias', { nome: 'Banco', provedor: 'SIMULADO' })).body.id;
    cliente = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'Maria Cliente' })).body.id;
    fornecedor = (await como(A).post('/pessoas', { tipoPessoa: 'PJ', documento: '11222333000181', nome: 'Fornecedor', ehCliente: false, ehFornecedor: true })).body.id;
    produto = (await como(A).post('/itens', { codigo: 'ROT', descricao: 'Roteador', tipo: 'PRODUTO', preco: '250,00' })).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('cria orçamento com itens, desconto e frete; o vendedor é quem criou', async () => {
    const r = await como(tokenOper).post('/pedidos', {
      clienteId: cliente,
      validade: '2026-12-31',
      condicaoPagamento: '2x no boleto',
      desconto: '20,00',
      frete: 15,
      observacoesExtras: { 'prazo-instalacao': 'Instalar até sexta' },
      itens: [
        { itemId: produto, descricao: 'Roteador', quantidade: 2, valorUnitario: 250 },
        { descricao: 'Instalação', valorUnitario: '80,00' },
      ],
    });
    expect(r.status).toBe(201);
    p1 = r.body;
    expect(p1.numero).toBe(1);
    expect(p1.status).toBe('ORCAMENTO');
    expect(p1.subtotal).toBe('580.00');
    expect(p1.total).toBe('575.00');
    expect(p1.vendedor.nome).toBe('Vendedor');
    expect(p1.observacoesExtras).toEqual({ 'prazo-instalacao': 'Instalar até sexta' });
    const lista = (await como(A).get('/pedidos?busca=maria')).body;
    expect(lista.total).toBe(1);
    expect(lista.dados[0].total).toBe('575.00');
  });

  it('valida cliente, itens e permissões', async () => {
    expect((await como(A).post('/pedidos', { clienteId: fornecedor, itens: [{ descricao: 'X', valorUnitario: 1 }] })).status).toBe(400);
    expect((await como(A).post('/pedidos', { clienteId: cliente, itens: [] })).status).toBe(400);
    expect((await como(tokenLeitura).post('/pedidos', { clienteId: cliente, itens: [{ descricao: 'X', valorUnitario: 1 }] })).status).toBe(403);
  });

  it('edição parcial mantém o resto e não fatura orçamento', async () => {
    const r = await como(A).patch(`/pedidos/${p1.id}`, { condicaoPagamento: '3x no boleto' });
    expect(r.status).toBe(200);
    expect(r.body.itens).toHaveLength(2);
    expect(r.body.desconto).toBe('20.00');
    expect(r.body.frete).toBe('15.00');
    expect((await como(A).post(`/pedidos/${p1.id}/faturar`, { vencimento: '2027-01-10' })).status).toBe(400);
  });

  it('aprova e fatura em parcelas, já emitindo a cobrança', async () => {
    const ap = await como(tokenOper).post(`/pedidos/${p1.id}/status`, { status: 'APROVADO' });
    expect(ap.status).toBe(200);
    expect(ap.body.aprovadoEm).toBeTruthy();
    // Só o financeiro fatura.
    expect((await como(tokenOper).post(`/pedidos/${p1.id}/faturar`, { vencimento: '2027-01-10' })).status).toBe(403);
    const f = await como(A).post(`/pedidos/${p1.id}/faturar`, { vencimento: '2027-01-10', parcelas: 3, contaBancariaId: conta, emitirCobranca: true });
    expect(f.status).toBe(201);
    expect(f.body.status).toBe('FATURADO');
    expect(f.body.faturamento.map((l: any) => l.valor)).toEqual(['191.68', '191.66', '191.66']);
    expect(f.body.faturamento.map((l: any) => l.vencimento)).toEqual(['2027-01-10', '2027-02-10', '2027-03-10']);
    expect(f.body.cobrancas).toHaveLength(3);
    const receber = (await como(A).get('/lancamentos?tipo=RECEBER')).body.dados;
    expect(receber.every((l: any) => l.origem === 'PEDIDO' && l.categoria === 'Vendas')).toBe(true);
    // Faturado não volta nem é alterado.
    expect((await como(A).post(`/pedidos/${p1.id}/status`, { status: 'CANCELADO' })).status).toBe(400);
    expect((await como(A).patch(`/pedidos/${p1.id}`, { frete: 0 })).status).toBe(400);
  });

  it('estorna o pedido faturado pela conta a receber: contas e boletos cancelados, pedido volta para aprovado', async () => {
    const [l] = (await como(A).get('/lancamentos?tipo=RECEBER&status=ABERTO')).body.dados;
    await como(A).post(`/lancamentos/${l.id}/baixa`, {});
    const prev = await como(A).get(`/lancamentos/${l.id}/estorno`);
    expect(prev.body).toMatchObject({ tipo: 'PEDIDO', id: p1.id, documento: 'Pedido 1', contas: 3, pagas: 1, boletos: 2, notas: [] });
    expect((await como(tokenOper).post(`/lancamentos/${l.id}/estornar`)).status).toBe(403);
    expect((await como(B).post(`/lancamentos/${l.id}/estornar`)).status).toBe(404);
    const r = await como(A).post(`/lancamentos/${l.id}/estornar`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ contasCanceladas: 3, recebidasEstornadas: 1 });
    const p = (await como(A).get(`/pedidos/${p1.id}`)).body;
    expect(p.status).toBe('APROVADO');
    expect(p.faturamento.every((x: any) => x.status === 'CANCELADO')).toBe(true);
    expect((await como(A).post(`/pedidos/${p1.id}/estornar`)).status).toBe(400);
    // Fatura de novo.
    expect((await como(A).post(`/pedidos/${p1.id}/faturar`, { vencimento: '2027-01-10' })).body.status).toBe('FATURADO');
  });

  it('cancela orçamento e numera em sequência', async () => {
    const p2 = (await como(A).post('/pedidos', { clienteId: cliente, itens: [{ descricao: 'Cabo', valorUnitario: 10 }] })).body;
    expect(p2.numero).toBe(2);
    const c = await como(A).post(`/pedidos/${p2.id}/status`, { status: 'CANCELADO' });
    expect(c.body.status).toBe('CANCELADO');
    expect(c.body.historico.map((h: any) => h.acao)).toEqual(['CRIAR', 'CANCELAR']);
    expect((await como(A).get('/pedidos?status=CANCELADO')).body.total).toBe(1);
  });

  it('isola pedidos entre empresas', async () => {
    expect((await como(B).get('/pedidos')).body.total).toBe(0);
    expect((await como(B).get(`/pedidos/${p1.id}`)).status).toBe(404);
    const p = (await como(B).post('/pedidos', { clienteId: cliente, itens: [{ descricao: 'X1', valorUnitario: 1 }] }));
    expect(p.status).toBe(400);
  });
});
