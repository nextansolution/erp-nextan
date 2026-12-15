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
import { contatosEmLinha, emailDaOs, enderecoEmLinha, mensagemPadraoOs, nomePdfOs, pdfDaOs } from '../src/os/os-documento';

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
    delete: (url: string) => http.delete(`/api${url}`).set('Authorization', `Bearer ${token}`),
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
    // A lista conta os boletos em aberto da OS (a tela usa para oferecer mandar tudo por e-mail).
    const naLista = (await como(A).get('/ordens-servico?status=FATURADA')).body.dados.find((o: any) => o.id === os1.id);
    expect(naLista).toMatchObject({ boletosAbertos: 2, formaPagamento: null });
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
  it('OS de informática: tipo da empresa, garantia padrão, datas, equipamento e totais por tipo', async () => {
    const e = await como(A).patch('/empresa', { segmento: 'INFORMATICA', garantiaPadraoDias: 90 });
    expect(e.status).toBe(200);
    expect(e.body.segmento).toBe('INFORMATICA');
    expect((await como(tokenTecnico).patch('/empresa', { segmento: 'GERAL' })).status).toBe(403);
    // Observações criadas pela empresa (Configurações).
    const obs = await como(A).patch('/empresa', { camposObservacao: [{ id: 'senha', rotulo: 'Senha do equipamento', emOs: true, emPedido: false, imprimir: false }] });
    expect(obs.status).toBe(200);
    expect(obs.body.camposObservacao).toHaveLength(1);
    const repetida = await como(A).patch('/empresa', { camposObservacao: [{ id: 'a', rotulo: 'X' }, { id: 'b', rotulo: 'x' }] });
    expect(repetida.status).toBe(400);
    const ordem = await como(A).patch('/empresa', { ordemCamposOs: ['solucao', 'senha', 'solicitacao', 'equipamento'] });
    expect(ordem.body.ordemCamposOs).toEqual(['solucao', 'senha', 'solicitacao', 'equipamento']);
    expect((await como(A).patch('/empresa', { ordemCamposOs: ['a', 'a'] })).status).toBe(400);
    expect((await como(A).patch('/empresa', { ordemCamposPedido: ['observacoes', 'senha'] })).body.ordemCamposPedido).toEqual(['observacoes', 'senha']);
    expect((await como(A).patch('/empresa', { segmento: 'PADARIA' })).status).toBe(400);

    const peca = (await como(A).post('/itens', { codigo: 'SSD', descricao: 'SSD 480 GB', tipo: 'PRODUTO', preco: '250,00' })).body.id;
    const r = await como(tokenTecnico).post('/ordens-servico', {
      clienteId: cliente,
      dataAbertura: '2026-12-01',
      previsao: '2026-12-05',
      solicitacao: 'Notebook não liga',
      equipamento: 'Notebook Dell Inspiron 15, série ABC123, com carregador',
      observacoesExtras: { senha: '1234', vazio: '  ' },
      condicaoPagamento: 'À vista no Pix',
      observacoes: 'Cliente pediu desconto',
      itens: [
        { itemId: servico, tipo: 'SERVICO', descricao: 'Visita técnica', valorUnitario: '150' },
        { itemId: peca, tipo: 'PRODUTO', descricao: 'SSD 480 GB', quantidade: '2', valorUnitario: '250' },
      ],
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      dataAbertura: '2026-12-01',
      previsao: '2026-12-05',
      garantiaDias: 90,
      equipamento: 'Notebook Dell Inspiron 15, série ABC123, com carregador',
      observacoesExtras: { senha: '1234' },
      condicaoPagamento: 'À vista no Pix',
      totalServicos: '150.00',
      totalProdutos: '500.00',
      total: '650.00',
      anexos: [],
    });
    // Data da OS e garantia podem ser mudadas; busca acha pelo número de série.
    const alt = await como(tokenTecnico).patch(`/ordens-servico/${r.body.id}`, { dataAbertura: '2026-11-30', garantiaDias: null, solucao: 'Troca do SSD' });
    expect(alt.body).toMatchObject({ dataAbertura: '2026-11-30', garantiaDias: null, solucao: 'Troca do SSD' });
    expect((await como(tokenTecnico).patch(`/ordens-servico/${r.body.id}`, { garantiaDias: -1 })).status).toBe(400);
    const naLista = (await como(A).get('/ordens-servico?busca=abc123')).body.dados[0];
    expect(naLista.id).toBe(r.body.id);
    expect(naLista.temProduto).toBe(true);
    expect((await como(A).get('/ordens-servico?busca=Maria')).body.dados.at(-1).temProduto).toBe(false);
    await como(A).patch('/empresa', { segmento: 'GERAL', garantiaPadraoDias: null });
  });

  it('anexa, mostra e remove fotos da OS só da própria empresa', async () => {
    const os = (await como(A).get('/ordens-servico?busca=abc123')).body.dados[0];
    // PNG de 1x1 pixel.
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const a = await como(tokenTecnico).post(`/ordens-servico/${os.id}/anexos`, { nome: 'chegada.png', conteudoBase64: `data:image/png;base64,${png}` });
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ nome: 'chegada.png', tipoConteudo: 'image/png' });
    expect((await como(A).get(`/ordens-servico/${os.id}`)).body.anexos).toHaveLength(1);
    const img = await como(A).get(`/ordens-servico/${os.id}/anexos/${a.body.id}`);
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(Buffer.from(img.body).toString('base64')).toBe(png);
    // Arquivo que não é imagem é recusado, mesmo com nome de imagem.
    const falso = await como(A).post(`/ordens-servico/${os.id}/anexos`, { nome: 'x.png', conteudoBase64: Buffer.from('<script>').toString('base64') });
    expect(falso.status).toBe(400);
    // Outra empresa não vê nem apaga.
    expect((await como(B).get(`/ordens-servico/${os.id}/anexos/${a.body.id}`)).status).toBe(404);
    expect((await como(B).delete(`/ordens-servico/${os.id}/anexos/${a.body.id}`)).status).toBe(404);
    expect((await como(tokenTecnico).delete(`/ordens-servico/${os.id}/anexos/${a.body.id}`)).status).toBe(200);
    expect((await como(A).get(`/ordens-servico/${os.id}`)).body.anexos).toHaveLength(0);
  });
  it('estorna o faturamento e exclui a OS (sem apagar do banco)', async () => {
    expect((await como(A).delete(`/ordens-servico/${os1.id}`)).status).toBe(400);
    expect((await como(tokenTecnico).post(`/ordens-servico/${os1.id}/estornar`)).status).toBe(403);
    const r = await como(A).post(`/ordens-servico/${os1.id}/estornar`);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('CONCLUIDA');
    expect(r.body.faturamento.every((l: any) => l.status === 'CANCELADO')).toBe(true);
    expect((await como(A).post(`/ordens-servico/${os1.id}/estornar`)).status).toBe(400);
    expect((await como(tokenTecnico).delete(`/ordens-servico/${os1.id}`)).status).toBe(403);
    expect((await como(B).delete(`/ordens-servico/${os1.id}`)).status).toBe(404);
    expect((await como(A).delete(`/ordens-servico/${os1.id}`)).status).toBe(200);
    expect((await como(A).get(`/ordens-servico/${os1.id}`)).status).toBe(404);
    expect((await como(A).get('/ordens-servico')).body.dados.some((o: any) => o.id === os1.id)).toBe(false);
    const owner = new Pool({ connectionString: OWNER_URL });
    const { rows } = await owner.query('select excluida_em from ordens_servico where id = $1', [os1.id]);
    await owner.end();
    expect(rows[0].excluida_em).not.toBeNull();
  });

  it('agrupa em dois passos: a prévia não muda nada; ao salvar a OS nova, as originais ficam agrupadas', async () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const x = (await como(A).post('/ordens-servico', {
      clienteId: cliente,
      solicitacao: 'Notebook não liga',
      equipamento: 'Notebook Dell',
      prioridade: 'NORMAL',
      desconto: '5,00',
      garantiaDias: 30,
      observacoes: 'Cliente pediu urgência',
      itens: [{ descricao: 'Troca de fonte', tipo: 'PRODUTO', valorUnitario: '100,00' }],
    })).body;
    const y = (await como(A).post('/ordens-servico', {
      clienteId: cliente,
      solicitacao: 'Impressora atolando',
      equipamento: 'Impressora HP\nNotebook Dell',
      prioridade: 'URGENTE',
      desconto: '10,00',
      garantiaDias: 90,
      itens: [{ descricao: 'Limpeza', valorUnitario: '50,00' }],
    })).body;
    await como(A).post(`/ordens-servico/${y.id}/status`, { status: 'EM_ANDAMENTO' });
    await como(A).post(`/ordens-servico/${y.id}/anexos`, { nome: 'hp.png', conteudoBase64: png });
    const z = (await como(A).post('/ordens-servico', { clienteId: outroCliente, solicitacao: 'Outro cliente' })).body;

    // Regras: mínimo de duas, mesmo cliente, empresa.
    expect((await como(A).post('/ordens-servico/agrupar/previa', { ids: [x.id] })).status).toBe(400);
    expect((await como(A).post('/ordens-servico/agrupar/previa', { ids: [x.id, z.id] })).body.message).toMatch(/mesmo cliente/);
    expect((await como(B).post('/ordens-servico/agrupar/previa', { ids: [x.id, y.id] })).status).toBe(404);

    // Prévia: monta tudo, mas as originais continuam como estavam.
    const p = await como(tokenTecnico).post('/ordens-servico/agrupar/previa', { ids: [y.id, x.id] });
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ clienteId: cliente, prioridade: 'URGENTE', garantiaDias: 90, desconto: '15.00', fotos: 1 });
    expect(p.body.itens).toHaveLength(2);
    expect(p.body.solicitacao).toBe(`OS ${x.numero}: Notebook não liga\nOS ${y.numero}: Impressora atolando`);
    expect(p.body.equipamento).toBe('Notebook Dell\nImpressora HP');
    expect(p.body.observacoes).toContain(`Agrupa as OS ${x.numero}, ${y.numero}.`);
    expect(p.body.agrupa.map((o: any) => o.numero)).toEqual([x.numero, y.numero]);
    expect((await como(A).get(`/ordens-servico/${x.id}`)).body.status).toBe('ABERTA');

    // A OS nova de outro cliente não pode levar as OS.
    const { agrupa, fotos, ...dados } = p.body;
    expect((await como(A).post('/ordens-servico', { ...dados, clienteId: outroCliente, agruparIds: [x.id, y.id] })).body.message).toMatch(/mesmo cliente/);
    expect((await como(A).get(`/ordens-servico/${x.id}`)).body.status).toBe('ABERTA');

    // Salvou a OS nova (o usuário pode ter mudado o texto): agora sim, agrupadas.
    const r = await como(tokenTecnico).post('/ordens-servico', { ...dados, solicitacao: 'Revisão geral', agruparIds: [x.id, y.id] });
    expect(r.status).toBe(201);
    const nova = r.body;
    expect(nova).toMatchObject({ status: 'ABERTA', solicitacao: 'Revisão geral', total: '135.00' });
    expect(nova.anexos).toHaveLength(1);
    expect(nova.agrupadas.map((o: any) => o.numero)).toEqual([x.numero, y.numero]);
    const xo = (await como(A).get(`/ordens-servico/${x.id}`)).body;
    expect(xo).toMatchObject({ status: 'AGRUPADA', total: '95.00', agrupadaNa: { id: nova.id, numero: nova.numero } });
    expect((await como(A).patch(`/ordens-servico/${x.id}`, { solicitacao: 'mudar' })).status).toBe(400);
    expect((await como(A).post('/ordens-servico/agrupar/previa', { ids: [x.id, nova.id] })).body.message).toMatch(/agrupada/);

    // Desfazer: as originais voltam como estavam e a nova é cancelada.
    expect((await como(A).post(`/ordens-servico/${x.id}/desagrupar`)).status).toBe(400);
    expect((await como(B).post(`/ordens-servico/${nova.id}/desagrupar`)).status).toBe(404);
    const d = await como(tokenTecnico).post(`/ordens-servico/${nova.id}/desagrupar`);
    expect(d.status).toBe(200);
    expect((await como(A).get(`/ordens-servico/${x.id}`)).body).toMatchObject({ status: 'ABERTA', agrupadaNa: null });
    expect((await como(A).get(`/ordens-servico/${y.id}`)).body.status).toBe('EM_ANDAMENTO');
    expect((await como(A).get(`/ordens-servico/${nova.id}`)).body).toMatchObject({ status: 'CANCELADA', agrupadas: [] });
  });

  it('agrupar OS todas concluídas já deixa a nova pronta para faturar; faturada não desagrupa', async () => {
    const a = (await como(A).post('/ordens-servico', { clienteId: outroCliente, solicitacao: 'Formatar PC', itens: [{ descricao: 'Formatação', valorUnitario: '120,00' }] })).body;
    const b = (await como(A).post('/ordens-servico', { clienteId: outroCliente, solicitacao: 'Formatar PC', itens: [{ descricao: 'Backup', valorUnitario: '80,00' }] })).body;
    for (const o of [a, b]) await como(A).post(`/ordens-servico/${o.id}/status`, { status: 'CONCLUIDA' });
    const { agrupa, fotos, ...dados } = (await como(A).post('/ordens-servico/agrupar/previa', { ids: [a.id, b.id] })).body;
    const nova = (await como(A).post('/ordens-servico', { ...dados, agruparIds: [a.id, b.id] })).body;
    expect(nova).toMatchObject({ status: 'CONCLUIDA', solicitacao: 'Formatar PC', total: '200.00' });
    expect((await como(A).post(`/ordens-servico/${nova.id}/faturar`, { vencimento: '2026-12-20' })).body.status).toBe('FATURADA');
    expect((await como(A).post(`/ordens-servico/${nova.id}/desagrupar`)).body.message).toMatch(/estorne/);
    await como(A).post(`/ordens-servico/${nova.id}/estornar`);
    expect((await como(A).post(`/ordens-servico/${nova.id}/desagrupar`)).status).toBe(200);
    expect((await como(A).get(`/ordens-servico/${a.id}`)).body.status).toBe('CONCLUIDA');
  });

  it('meios de pagamento: a empresa configura prazos; a OS usa o meio ou datas do calendário e o faturamento segue as datas', async () => {
    const m = await como(A).post('/meios-pagamento', { nome: '7/14/21 no boleto', forma: 'BOLETO', dias: [21, 7, 14] });
    expect(m.status).toBe(201);
    expect(m.body.dias).toEqual([7, 14, 21]);
    expect((await como(A).post('/meios-pagamento', { nome: 'Repetido', forma: 'PIX', dias: [7, 7] })).status).toBe(400);
    expect((await como(tokenTecnico).post('/meios-pagamento', { nome: 'Técnico', forma: 'PIX', dias: [0] })).status).toBe(403);
    expect((await como(tokenTecnico).get('/meios-pagamento')).body.map((x: any) => x.id)).toContain(m.body.id);
    expect((await como(B).get('/meios-pagamento')).body).toHaveLength(0);
    expect((await como(B).patch(`/meios-pagamento/${m.body.id}`, { ativo: false })).status).toBe(404);

    // OS com o meio: guarda o meio e ignora datas soltas.
    const os = (await como(A).post('/ordens-servico', {
      clienteId: cliente,
      solicitacao: 'Instalar rede',
      meioPagamentoId: m.body.id,
      vencimentos: ['2027-01-01'],
      itens: [{ descricao: 'Instalação', valorUnitario: '100,00' }],
    })).body;
    expect(os).toMatchObject({ meioPagamentoId: m.body.id, vencimentos: null });
    // Meio de outra empresa não vale.
    const mB = (await como(B).post('/meios-pagamento', { nome: 'Da outra', forma: 'PIX', dias: [0] })).body;
    expect((await como(A).patch(`/ordens-servico/${os.id}`, { meioPagamentoId: mB.id })).status).toBe(400);

    // Sem meio: datas escolhidas no calendário, guardadas em ordem.
    const os2 = (await como(A).patch(`/ordens-servico/${os.id}`, { meioPagamentoId: null, vencimentos: ['2027-01-20', '2027-01-05', '2027-01-12'] })).body;
    expect(os2.vencimentos).toEqual(['2027-01-05', '2027-01-12', '2027-01-20']);

    // Faturamento com as datas: 3 parcelas nas datas certas, valor dividido.
    await como(A).post(`/ordens-servico/${os.id}/status`, { status: 'CONCLUIDA' });
    const f = await como(A).post(`/ordens-servico/${os.id}/faturar`, { vencimentos: os2.vencimentos });
    expect(f.status).toBe(201);
    expect(f.body.faturamento.map((l: any) => [l.vencimento, l.valor])).toEqual([
      ['2027-01-05', '33.34'],
      ['2027-01-12', '33.33'],
      ['2027-01-20', '33.33'],
    ]);
    expect((await como(A).post(`/ordens-servico/${os.id}/faturar`, {})).status).toBe(400);

    // Inativado: some das escolhas novas.
    expect((await como(A).patch(`/meios-pagamento/${m.body.id}`, { ativo: false })).body.ativo).toBe(false);
    const os3 = (await como(A).post('/ordens-servico', { clienteId: cliente, solicitacao: 'Outra', meioPagamentoId: m.body.id }));
    expect(os3.body.message).toMatch(/inativo/);
  });

  it('Pix: chave na conta bancária e código copia e cola com o valor', async () => {
    expect((await como(A).post('/pix/codigo', { valor: '100,00' })).body.message).toMatch(/chave Pix/);
    expect((await como(A).patch(`/contas-bancarias/${conta}`, { chavePix: 'não é chave' })).status).toBe(400);
    expect((await como(tokenTecnico).patch(`/contas-bancarias/${conta}`, { chavePix: '11.222.333/0001-81' })).status).toBe(403);
    const c = await como(A).patch(`/contas-bancarias/${conta}`, { chavePix: '11.222.333/0001-81', pixNome: 'NEXTAN', pixCidade: 'Campinas' });
    expect(c.body.chavePix).toBe('11222333000181');
    const r = await como(tokenTecnico).post('/pix/codigo', { valor: '150,50', txid: 'OS 12' });
    expect(r.status).toBe(200);
    expect(r.body.codigo).toMatch(/^000201/);
    expect(r.body.codigo).toContain('011411222333000181');
    expect(r.body.codigo).toContain('5406150.50');
    expect(r.body.codigo).toContain('0504OS12');
    expect((await como(A).post('/pix/codigo', { valor: '0' })).status).toBe(400);
    // Outra empresa não usa a chave desta.
    expect((await como(B).post('/pix/codigo', { valor: '10' })).status).toBe(400);
    expect((await como(B).post('/pix/codigo', { valor: '10', contaBancariaId: conta })).status).toBe(400);
  });
  it('orçamento: marca na OS, aparece na lista, sai como "Orçamento" no documento e deixa de ser ao faturar', async () => {
    const r = await como(tokenTecnico).post('/ordens-servico', {
      clienteId: cliente,
      orcamento: true,
      solicitacao: 'Orçar troca de tela',
      itens: [{ descricao: 'Tela', valorUnitario: '300,00' }],
    });
    expect(r.status).toBe(201);
    expect(r.body.orcamento).toBe(true);
    const naLista = (await como(A).get('/ordens-servico?busca=troca de tela')).body.dados[0];
    expect(naLista.orcamento).toBe(true);
    // Sem o campo, a OS continua como estava; desmarcar grava no histórico.
    expect((await como(A).post('/ordens-servico', { clienteId: cliente, solicitacao: 'OS comum' })).body.orcamento).toBe(false);
    expect((await como(A).patch(`/ordens-servico/${r.body.id}`, { solucao: 'ok' })).body.orcamento).toBe(true);
    const os = r.body;
    expect(nomePdfOs(os.numero, true)).toBe(`Orcamento-${os.numero}.pdf`);
    expect(emailDaOs({ ...os, total: '300.00' }, { razaoSocial: 'NEXTAN' } as any, null, 'Olá', false).texto).toContain(`--- Orçamento nº ${os.numero}`);
    expect(mensagemPadraoOs(os)).toContain('do orçamento');
    // Faturou = o cliente aprovou: deixa de ser orçamento.
    await como(A).post(`/ordens-servico/${os.id}/status`, { status: 'CONCLUIDA' });
    const f = await como(A).post(`/ordens-servico/${os.id}/faturar`, { vencimento: '2026-12-20' });
    expect(f.status).toBe(201);
    expect(f.body.orcamento).toBe(false);
  });

  it('impressão: endereço e contatos da empresa e do cliente no topo', async () => {
    expect((await como(A).patch('/empresa', { cep: '1234' })).status).toBe(400);
    expect((await como(tokenTecnico).patch('/empresa', { cidade: 'X' })).status).toBe(403);
    const e = await como(A).patch('/empresa', {
      cep: '13010100',
      logradouro: 'Rua das Flores',
      numero: '100',
      complemento: 'Sala 2',
      bairro: 'Centro',
      cidade: 'Campinas',
      uf: 'sp',
      whatsapp: '19999998888',
      site: 'www.nextan.com.br',
    });
    expect(e.status).toBe(200);
    expect(e.body).toMatchObject({ uf: 'SP', site: 'www.nextan.com.br' });
    expect(enderecoEmLinha(e.body)).toBe('Rua das Flores, 100, Sala 2 · Centro · Campinas/SP · CEP 13010-100');

    await como(A).patch(`/pessoas/${outroCliente}`, { email: 'jose@x.com', telefone: '1933334444', whatsapp: '1933334444', cep: '13010200', logradouro: 'Av. Brasil', numero: '50', bairro: 'Jardim', cidade: 'Campinas', uf: 'SP' });
    const os = (await como(A).post('/ordens-servico', { clienteId: outroCliente, solicitacao: 'Visita' })).body;
    expect(os.cliente).toMatchObject({ email: 'jose@x.com', logradouro: 'Av. Brasil', cidade: 'Campinas', uf: 'SP' });
    // WhatsApp igual ao telefone não repete.
    expect(contatosEmLinha(os.cliente)).toBe('Tel. (19) 3333-4444 · jose@x.com');
    const pdf = await pdfDaOs(os, e.body, null, null);
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');

    await como(A).patch('/empresa', { cep: null, logradouro: null, numero: null, complemento: null, bairro: null, cidade: null, uf: null, whatsapp: null, site: null });
  });
});
