/** Migrador de dados: backup do VHSYS, planilha com IA e sem IA, desfazer e isolamento. Dados inventados. */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';
process.env.ROTINAS_DESLIGADAS = 'true';

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { rodarMigracoes } from '../src/db/migrate';
import { CLIENTE_ANTHROPIC } from '../src/ia/provedor';
import { lerCsv, lerXlsx, decodificar } from '../src/migracao/leitura';
import { data, numero } from '../src/migracao/valores';

class ClaudeFalso {
  roteiro: (object | Error)[] = [];
  messages = {
    create: async (pedido: any) => {
      const passo = this.roteiro.shift() ?? new Error('sem IA');
      if (passo instanceof Error) throw passo;
      return { id: 'msg', type: 'message', role: 'assistant', model: pedido.model, content: [{ type: 'tool_use', id: 't1', name: 'mapear_colunas', input: passo }], stop_reason: 'tool_use', usage: { input_tokens: 500, output_tokens: 100 } };
    },
  };
}

const latin1 = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'));
const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');

/** Um backup pequeno no formato do VHSYS (clientes em Latin-1, produtos com vírgula, datas misturadas). */
function backupVhsys() {
  const clientes = [
    '"ID (Mantem o vinculo ao cadastro)";"Tipo Pessoa (PJ/PF)";"Tipo Cadastro (Cliente/Fornecedor/Ambos)";CNPJ/CPF;"Razao Social/Nome";Fantasia;Endereco;Numero;Bairro;Complemento;CEP;Cidade;"Codigo IBGE/Cidade";UF;Contato;Telefone;Celular;Fax;E-mail;"Inscricao Estadual/RG";"Inscricao Municipal";"Inscricao Suframa";Observacoes;"Data de Nascimento";Site;"Consumidor Final";"Regime Tributario";"Situacao (Ativo/Inativo)";"ID Vendedor";"Nome Vendedor"',
    '101;PJ;Cliente;11.222.333/0001-81;"PADARIA SÃO JOÃO LTDA";"Pão Bom";"Rua das Flores";10;Centro;;80000-000;Curitiba;4106902;PR;Maria;(41) 3333-4444;(41) 99999-8888;;contato@padaria.com.br;1234567890;;;;0000-00-00;;0;0;Ativo;;',
    '102;PF;Cliente;529.982.247-25;"JOSÉ DA SILVA";;;;;;;;0;;;;41988887777;;jose@email;123456789;;;;0000-00-00;;0;0;Ativo;;',
    '103;PJ;Fornecedor;;"ENERGIA ELÉTRICA S A";COPEL;;;;;;;0;;;;;;;;;;;0000-00-00;;0;0;Ativo;;',
  ].join('\r\n');
  const produtos = [
    '"Código do Produto (60)","Tipo (Produto/Servico)","Nome do Produto (120)",Fornecedor,"ID Fornecedor","Unidade (06)","Valor Venda (Tabela Padrão)","NCM (8)","Código de Barras (GTIN-8,12,13,14)","Situação (Ativo/Inativo)"',
    'AR0001,Servico,"ACESSO REMOTO",,0,,"90,00",,,Ativo',
    'SSD120,Produto,"SSD 120GB",,0,UN,"189,90",84717012,,Ativo',
  ].join('\n');
  const bancos = 'Codigo;Nome;"Saldo Inicial";Agencia;Conta;Multa;Situacao\n1;"BANCO CORA";0,00;0001;123;2,00;Ativo';
  const receber = [
    'Vencimento;"Nome Receita";Conta;Categoria;Cliente;Valor;"Data Emissao";"Nro. Documento";"Forma de Pagamento";Observacoes;"Centro de Custos";Situacao;"Data de Pagamento"',
    '20/02/2026;"Ordem de Serviço 7";"BANCO CORA";Serviços;"PADARIA SÃO JOÃO LTDA";1.359,90;2026-02-20;"7 - 1";PIX;"OS nro. 7";;Pago;2026-03-02',
    '07/12/2026;"MENSALIDADE SUPORTE - DEZ/26";"BANCO CORA";Mensalidades;"JOSÉ DA SILVA";150,00;2026-11-30;;Boleto;;;Atrasado;0000-00-00',
    '10/12/2026;"Venda balcão";"CONTA STONE";Vendas;"CLIENTE SEM CADASTRO";50,00;2026-12-01;;PIX;;;Aberto;0000-00-00',
  ].join('\n');
  const pagar = [
    'Vencimento;"Nome Despesa";Conta;Categoria;Fornecedor;Valor;"Data Emissao";"Nro. Documento";"Forma de Pagamento";Observacoes;"Centro de Custos";Situacao;"Data de Pagamento"',
    '15/11/2026;"Conta de luz";"BANCO CORA";Energia;"ENERGIA ELÉTRICA S A";320,55;2026-11-01;;Boleto;;;Pago;2026-11-14',
    '15/12/2026;"Aluguel";"BANCO CORA";Aluguel;"JOSÉ DA SILVA";1.000,00;2026-12-01;;Boleto;;;Aberto;0000-00-00',
  ].join('\n');
  const os = [
    'Ordem;Cliente;"Tipo Ordem";Vendedor;"Valor Servicos";"Valor Pecas";"Valor Despesas";"Valor Desconto";"Valor Total";Parcelas;"Data da OS";"Data da Entrega";"Data da Realizacao";"Hora da Realizacao";Garantia;Equipamento;Problema;Recebimento;Laudo;Referencia;Observacoes;"Observacoes Internas";"Data Cadastro";Situacao',
    '7;"PADARIA SÃO JOÃO LTDA";OS;;170,00;189,90;1.000,00;0,00;1.359,90;1;2026-02-20;2026-02-20;0000-00-00;00:00:00;"90 dias";"PC CAIXA";"LENTIDÃO";;"Trocado SSD";;;;"2026-02-20 15:30:29";"Em Aberto"',
    '8;"JOSÉ DA SILVA";ORC;;90,00;0,00;0,00;0,00;90,00;0;2026-03-01;0000-00-00;0000-00-00;00:00:00;;;"Orçar formatação";;;;;;"2026-03-01 10:00:00";"Em Aberto"',
  ].join('\n');
  const osServicos = 'Ordem;Servico;Qtde/Horas;"Valor Unitario";"Valor Total"\n7;"ACESSO REMOTO";1.00;170.000000;170.00\n8;"FORMATAÇÃO";1.00;90.000000;90.00';
  const osProdutos = 'Ordem;Produto;Qtde;"Valor Unitario";"Valor Total"\n7;"SSD 120GB";1.0000;189.900000;189,90';
  const osParcelas = 'Ordem;Data;Valor;"Forma de Pagamento";Observacoes\n7;20/02/2026;1.359,90;PIX;';
  const recorrentes = [
    'Servico;Cliente;Vendedor;"Valor Servicos";"Valor Desconto";"Valor Total";Vencimento;"Gerar Fatura";"Tipo Registro";Referencia;"Data Inicio";"Data Final";Observacoes;"Observacoes Internas";"Data Cadastro";Situacao',
    '2;"JOSÉ DA SILVA";;0,00;10,00;140,00;7;5;Boleto;"MENSALIDADE SUPORTE";2026-01-30;0000-00-00;;;"2026-02-20 14:30:09";"Em Aberto"',
  ].join('\n');
  const recServicos = 'Servico;Nome;Observacao;Frequencia;"Prox. Mes";"Valor Total"\n2;"SUPORTE MENSAL";;1;2027-01-01;150,00';
  const pedidos = 'Pedido;Cliente;Vendedor;"Valor Produtos";"Valor IPI";"Valor Frete";"Valor Desconto";"Peso Bruto";"Peso Liquido";"Valor Total";Parcelas;Transportadora;"Data do Pedido";"Prazo de Entrega";Referencia;Observacoes;"Observacoes Internas";"Data Cadastro";Situacao\n1;"PADARIA SÃO JOÃO LTDA";;189,90;0,00;0,00;0,00;0,00;0,00;189,90;1;;2026-04-01;;;;;"2026-04-01 10:00:00";Atendido';
  const pedidosProdutos = 'Pedido;Produto;Qtde;IPI;ICMS;"Valor Unitario";"Valor Total";"Peso Bruto";"Peso Liquido"\n1;"SSD 120GB";1.0000;0,00;0,00;189.900000;189,90;0,00;0,00';
  return zipSync({
    'cadastros/clientes.csv': latin1(clientes),
    'cadastros/produtos.csv': strToU8(produtos),
    'cadastros/bancos.csv': strToU8(bancos),
    'financeiro/contasreceber.csv': latin1(receber),
    'financeiro/contaspagar.csv': latin1(pagar),
    'servicos/ordensservico.csv': latin1(os),
    'servicos/ordensservico_servicos.csv': latin1(osServicos),
    'servicos/ordensservico_produtos.csv': strToU8(osProdutos),
    'servicos/ordensservico_parcelas.csv': strToU8(osParcelas),
    'servicos/servicosrecorrentes.csv': latin1(recorrentes),
    'servicos/servicosrecorrentes_servicos.csv': strToU8(recServicos),
    'vendas/pedidos.csv': latin1(pedidos),
    'vendas/pedidos_produtos.csv': strToU8(pedidosProdutos),
  });
}

describe('ERP NEXTAN, migrador de dados', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let owner: Pool;
  const claude = new ClaudeFalso();
  let A: string;
  let B: string;
  let leituraA: string;
  let importacaoVhsys: string;

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    patch: (url: string, corpo: object = {}) => http.patch(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });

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
    B = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Outra', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } })).body.token;
    await como(A).post('/usuarios', { nome: 'Leitura A', email: 'l@a.com', senha: 'senha-forte-123', perfil: 'LEITURA' });
    leituraA = (await http.post('/api/auth/login').send({ email: 'l@a.com', senha: 'senha-forte-123' })).body.token;
    // Já existe no ERP: a conta Cora (com outro nome) e um cliente com o mesmo CPF do backup.
    await como(A).post('/contas-bancarias', { nome: 'Cora', provedor: 'MANUAL' });
    await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'José da Silva' });
  });

  afterAll(async () => {
    await owner.end();
    await app?.close();
  });

  it('entende números, datas e textos como os sistemas exportam', () => {
    expect(numero('1.587,83')).toBe(1587.83);
    expect(numero('189.900000')).toBe(189.9);
    expect(numero('1.0000')).toBe(1);
    expect(numero('R$ 1.234.567,00')).toBe(1234567);
    expect(numero('1,234.50')).toBe(1234.5);
    expect(numero('-50,00')).toBe(-50);
    expect(numero('abc')).toBeNull();
    expect(data('20/02/2026')).toBe('2026-02-20');
    expect(data('2026-02-20 15:30:29')).toBe('2026-02-20');
    expect(data('0000-00-00')).toBeNull();
    expect(data('31/02/2026')).toBeUndefined();
    expect(data('46073')).toBe('2026-02-20');
    expect(decodificar(latin1('SÃO JOÃO'))).toBe('SÃO JOÃO');
    const t = lerCsv('a;"b ""c""";d\n1;"linha\nquebrada";3\n', 'x.csv');
    expect(t.cabecalho).toEqual(['a', 'b "c"', 'd']);
    expect(t.linhas).toEqual([['1', 'linha\nquebrada', '3']]);
  });

  it('reconhece o backup do VHSYS e mostra a prévia por etapa, sem gravar nada', async () => {
    const r = await como(A).post('/migracao', { arquivo: 'backup_1_17122026.zip', conteudo: b64(backupVhsys()) });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ origem: 'VHSYS', status: 'ANALISADA' });
    importacaoVhsys = r.body.id;
    const etapa = (id: string) => r.body.previa.etapas.find((e: any) => e.id === id);
    expect(etapa('contas')).toMatchObject({ novos: 0, existentes: 1 }); // "BANCO CORA" = "Cora"
    // 3 do cadastro (José já existia) + "CLIENTE SEM CADASTRO" que aparece só no financeiro.
    expect(etapa('pessoas')).toMatchObject({ novos: 3, existentes: 1, erros: 0 });
    expect(etapa('pessoas').linhas.find((l: any) => l.titulo.startsWith('JOSÉ')).mensagens.join(' ')).toMatch(/Já existe no ERP/);
    expect(etapa('produtos')).toMatchObject({ novos: 1 });
    expect(etapa('servicos')).toMatchObject({ novos: 1 });
    expect(etapa('contratos')).toMatchObject({ novos: 1 });
    expect(etapa('os')).toMatchObject({ novos: 2 });
    expect(etapa('receber')).toMatchObject({ novos: 3 });
    expect(etapa('pagar')).toMatchObject({ novos: 2 });
    expect(JSON.stringify(etapa('receber'))).toContain('Conta \\"CONTA STONE\\" não existe no ERP');
    expect((await owner.query('select count(*)::int n from pessoas')).rows[0].n).toBe(1);
  });

  it('desmarca linhas (e o que depende delas) e baixa a prévia em Excel', async () => {
    const etapa = (b: any, id: string) => b.previa.etapas.find((e: any) => e.id === id);
    const antes = (await como(A).get(`/migracao/${importacaoVhsys}`)).body;
    const avulso = etapa(antes, 'pessoas').linhas.find((l: any) => l.titulo.startsWith('CLIENTE SEM CADASTRO'));
    const luz = etapa(antes, 'pagar').linhas.find((l: any) => l.titulo.includes('Conta de luz'));
    const r = await como(A).patch(`/migracao/${importacaoVhsys}`, { excluir: [avulso.chave, luz.chave] });
    expect(etapa(r.body, 'pessoas')).toMatchObject({ novos: 2, fora: 1 });
    expect(etapa(r.body, 'pagar')).toMatchObject({ novos: 1, fora: 1 });
    // A conta do cliente desmarcado também fica de fora, com o motivo.
    expect(etapa(r.body, 'receber')).toMatchObject({ novos: 2, erros: 1 });
    expect(JSON.stringify(etapa(r.body, 'receber').linhas)).toContain('foi desmarcado');

    const x = await como(A).get(`/migracao/${importacaoVhsys}/planilha`).buffer(true).parse((res, cb) => {
      const partes: Buffer[] = [];
      res.on('data', (c: Buffer) => partes.push(c));
      res.on('end', () => cb(null, Buffer.concat(partes)));
    });
    expect(x.status).toBe(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    const arquivos = unzipSync(new Uint8Array(x.body));
    expect(Object.keys(arquivos).filter((k) => k.startsWith('xl/worksheets/'))).toHaveLength(9);
    const contas = lerXlsx(arquivos, 'c.xlsx');
    expect(contas.cabecalho.slice(0, 4)).toEqual(['Situação', 'Observações da importação', 'Arquivo e linha', 'Nome']);
    const pagar = strFromU8(arquivos['xl/worksheets/sheet9.xml']);
    expect(pagar).toContain('Desmarcada');
    expect(pagar).toContain('<v>320.55</v>');

    const volta = await como(A).patch(`/migracao/${importacaoVhsys}`, { incluir: [avulso.chave, luz.chave] });
    expect(etapa(volta.body, 'pessoas')).toMatchObject({ novos: 3, fora: 0 });
    expect(etapa(volta.body, 'receber')).toMatchObject({ novos: 3, erros: 0 });
  });

  it('importa tudo ligado: OS faturada com a conta, contrato a partir do próximo mês, fornecedor marcado', async () => {
    const r = await como(A).post(`/migracao/${importacaoVhsys}/importar`, {});
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'IMPORTADA' });

    const padaria = (await owner.query(`select * from pessoas where nome like 'PADARIA%'`)).rows[0];
    expect(padaria).toMatchObject({ documento: '11222333000181', tipo_pessoa: 'PJ', nome_fantasia: 'Pão Bom', cep: '80000000', whatsapp: '41999998888', email: 'contato@padaria.com.br' });
    expect(padaria.observacoes).toContain('Contato: Maria');
    const jose = (await owner.query(`select * from pessoas where documento = '52998224725'`)).rows;
    expect(jose).toHaveLength(1); // não duplicou
    expect(jose[0].eh_fornecedor).toBe(true); // aparece no contas a pagar
    const copel = (await owner.query(`select * from pessoas where nome like 'ENERGIA%'`)).rows[0];
    expect(copel).toMatchObject({ eh_fornecedor: true, eh_cliente: false, tipo_pessoa: 'PJ', documento: null });

    const os = (await owner.query(`select * from ordens_servico order by numero`)).rows;
    expect(os.map((o: any) => [o.numero, o.status, o.orcamento])).toEqual([[7, 'FATURADA', false], [8, 'ABERTA', true]]);
    expect(os[0]).toMatchObject({ solicitacao: 'LENTIDÃO', solucao: 'Trocado SSD', garantia_dias: 90 });
    const itensOs = (await owner.query(`select descricao, quantidade, valor_unitario, item_id from os_itens where os_id = $1 order by descricao`, [os[0].id])).rows;
    expect(itensOs.map((i: any) => [i.descricao, i.valor_unitario, !!i.item_id])).toEqual([['ACESSO REMOTO', '170.00', true], ['Despesas', '1000.00', false], ['SSD 120GB', '189.90', true]]);

    const receber = (await owner.query(`select * from lancamentos where tipo = 'RECEBER' order by vencimento`)).rows;
    expect(receber[0]).toMatchObject({ origem: 'OS', origem_id: os[0].id, status: 'PAGO', valor: '1359.90', valor_pago: '1359.90' });
    expect(receber[0].conta_bancaria_id).toBeTruthy();
    expect(receber[1]).toMatchObject({ status: 'ABERTO', valor: '150.00', origem: 'AVULSO' });
    expect(receber[2].conta_bancaria_id).toBeNull();

    const contrato = (await owner.query(`select *, data_inicio::text inicio from contratos`)).rows[0];
    expect(contrato).toMatchObject({ numero: 2, dia_vencimento: 7, cobrar_proporcional: false, status: 'ATIVO' });
    expect(contrato.inicio).toBe('2027-01-01');
    const itensContrato = (await owner.query(`select descricao, valor_unitario from contrato_itens order by valor_unitario desc`)).rows;
    expect(itensContrato).toEqual([{ descricao: 'SUPORTE MENSAL', valor_unitario: '150.00' }, { descricao: 'Desconto', valor_unitario: '-10.00' }]);
    // A mensalidade de dezembro já foi cobrada no VHSYS: o ERP não gera de novo.
    const rot = await como(A).post('/rotinas/cobranca', { hoje: '2026-12-01' });
    expect((await owner.query(`select count(*)::int n from lancamentos where origem = 'CONTRATO' and competencia = '2026-12-01'`)).rows[0].n).toBe(0);
    expect(rot.status).toBe(200);
    // Janeiro sim: dia 7, valor cheio menos o desconto.
    expect((await owner.query(`select valor, vencimento::text v from lancamentos where origem = 'CONTRATO'`)).rows).toEqual([{ valor: '140.00', v: '2027-01-07' }]);

    const ped = (await owner.query(`select * from pedidos`)).rows[0];
    expect(ped).toMatchObject({ numero: 1, status: 'FATURADO' });
    expect((await owner.query(`select count(*)::int n from auditoria where acao = 'IMPORTAR'`)).rows[0].n).toBeGreaterThan(10);
    expect((await owner.query(`select tabelas from importacoes where id = $1`, [importacaoVhsys])).rows[0].tabelas).toBeNull();
  });

  it('o mesmo backup de novo não duplica nada', async () => {
    const r = await como(A).post('/migracao', { arquivo: 'backup_1_17122026.zip', conteudo: b64(backupVhsys()) });
    for (const e of r.body.previa.etapas) expect([e.id, e.novos]).toEqual([e.id, 0]);
    expect((await como(A).post(`/migracao/${r.body.id}/importar`, {})).body.total).toBe(0);
  });

  it('desfaz a importação sem apagar: inativa cadastros e cancela contas', async () => {
    expect((await como(A).post(`/migracao/${importacaoVhsys}/desfazer`)).body).toMatchObject({ ok: true });
    expect((await owner.query(`select situacao from pessoas where nome like 'PADARIA%'`)).rows[0].situacao).toBe('INATIVO');
    expect((await owner.query(`select situacao from pessoas where documento = '52998224725'`)).rows[0].situacao).toBe('ATIVO'); // já existia
    expect((await owner.query(`select distinct status from lancamentos`)).rows).toEqual([{ status: 'CANCELADO' }]);
    expect((await owner.query(`select count(*)::int n from ordens_servico where excluida_em is null`)).rows[0].n).toBe(0);
    expect((await owner.query(`select status from contratos`)).rows[0].status).toBe('ENCERRADO');
    expect((await como(A).post(`/migracao/${importacaoVhsys}/desfazer`)).status).toBe(409);
  });

  it('importa por partes: só os clientes primeiro, depois o resto, sem duplicar', async () => {
    const etapa = (b: any, id: string) => b.previa.etapas.find((e: any) => e.id === id);
    const r = await como(A).post('/migracao', { arquivo: 'backup_partes.zip', conteudo: b64(backupVhsys()) });
    const depois = r.body.previa.etapas.map((e: any) => e.id).filter((id: string) => id !== 'pessoas').map((id: string) => `etapa:${id}`);
    const p1 = await como(A).patch(`/migracao/${r.body.id}`, { excluir: depois });
    expect(etapa(p1.body, 'pessoas')).toMatchObject({ depois: false });
    expect(etapa(p1.body, 'receber')).toMatchObject({ depois: true, novos: 0 });
    const imp1 = await como(A).post(`/migracao/${r.body.id}/importar`, {});
    expect(imp1.body.continuacao).toBeTruthy();
    expect((await owner.query(`select count(*)::int n from lancamentos where status <> 'CANCELADO'`)).rows[0].n).toBe(0);

    const resto = (await como(A).get(`/migracao/${imp1.body.continuacao}`)).body;
    expect(etapa(resto, 'pessoas')).toMatchObject({ depois: false });
    expect(etapa(p1.body, 'pessoas').completar).toBeGreaterThan(0); // reativa os inativados
    expect(etapa(resto, 'receber')).toMatchObject({ novos: 3, depois: false });
    const imp2 = await como(A).post(`/migracao/${resto.id}/importar`, {});
    expect(imp2.body).toMatchObject({ continuacao: null });
    // O cadastro inativado pelo Desfazer anterior volta a ficar ativo, sem duplicar.
    expect((await owner.query(`select situacao from pessoas where nome like 'PADARIA%'`)).rows).toEqual([{ situacao: 'ATIVO' }]);
    expect((await owner.query(`select count(*)::int n from contratos where status = 'ATIVO'`)).rows[0].n).toBe(1);
    // Desfaz as duas partes para os próximos testes.
    await como(A).post(`/migracao/${resto.id}/desfazer`);
    await como(A).post(`/migracao/${r.body.id}/desfazer`);
  });

  it('planilha de outro sistema: a IA reconhece as colunas e dá para corrigir', async () => {
    const csv = 'Nome do cliente;Documento;Fone;Mail;Cidade\nMercado Bom Preço ME;11.444.777/0001-61;(11) 3333-2222;compras@bompreco.com;São Paulo\nAna Souza;111.111.111-11;;ana@x.com;Santos\n';
    claude.roteiro = [{ tipo: 'PESSOAS', colunas: [{ indice: 0, campo: 'nome' }, { indice: 1, campo: 'documento' }, { indice: 2, campo: 'telefone' }, { indice: 3, campo: 'email' }, { indice: 4, campo: 'nome' }], tipoItem: null, nota: 'Lista de clientes.' }];
    const r = await como(A).post('/migracao', { arquivo: 'clientes-omie.csv', conteudo: b64(strToU8(csv)), sistema: 'Omie' });
    expect(r.body).toMatchObject({ origem: 'PLANILHA', tipo: 'PESSOAS', mapeadoPor: 'IA', notaIa: 'Lista de clientes.' });
    // Campo repetido vale só na primeira coluna; "Cidade" entra pelo título.
    expect(r.body.planilha.mapeamento).toEqual(['nome', 'documento', 'telefone', 'email', 'cidade']);
    const linhas = r.body.previa.etapas[0].linhas;
    expect(linhas.find((l: any) => l.titulo.startsWith('Ana')).mensagens.join(' ')).toMatch(/CPF inválido/);
    expect((await owner.query(`select count(*)::int n from uso_ia where recurso = 'MIGRACAO'`)).rows[0].n).toBe(1);

    const ajuste = await como(A).patch(`/migracao/${r.body.id}`, { mapeamento: ['nome', 'documento', 'whatsapp', 'email', null] });
    expect(ajuste.body).toMatchObject({ mapeadoPor: 'MANUAL' });
    expect((await como(A).post(`/migracao/${r.body.id}/importar`, {})).body.total).toBe(2);
    const mercado = (await owner.query(`select * from pessoas where documento = '11444777000161'`)).rows[0];
    expect(mercado).toMatchObject({ tipo_pessoa: 'PJ', whatsapp: '1133332222', cidade: null });
  });

  it('sem IA, reconhece pelos títulos; falta coluna obrigatória = sem prévia', async () => {
    const csv = 'Código;Descrição;Preço de venda;NCM\nP1;Cabo HDMI;"25,90";85444200\n;Instalação de rede;"150,00";\n';
    const r = await como(A).post('/migracao', { arquivo: 'produtos.csv', conteudo: b64(strToU8(csv)), tipo: 'ITENS' });
    expect(r.body).toMatchObject({ tipo: 'ITENS', mapeadoPor: 'AUTOMATICO' });
    expect(r.body.planilha.mapeamento).toEqual(['codigo', 'descricao', 'preco', 'ncm']);
    expect(r.body.previa.etapas[0]).toMatchObject({ novos: 2 });

    const semDesc = await como(A).patch(`/migracao/${r.body.id}`, { mapeamento: ['codigo', null, 'preco', 'ncm'] });
    expect(semDesc.body.previa).toBeNull();
    expect(semDesc.body.planilha.faltando).toEqual(['Descrição']);
    expect((await como(A).post(`/migracao/${r.body.id}/importar`, {})).status).toBe(400);
  });

  it('só o administrador usa; outra empresa não enxerga', async () => {
    expect((await como(leituraA).get('/migracao')).status).toBe(403);
    expect((await como(B).get(`/migracao/${importacaoVhsys}`)).status).toBe(404);
    expect((await como(B).get('/migracao')).body).toEqual([]);
    expect((await como(A).get('/migracao')).body.length).toBeGreaterThanOrEqual(3);
    const ruim = await como(A).post('/migracao', { arquivo: 'velho.xls', conteudo: b64(strToU8('x')) });
    expect(ruim.status).toBe(400);
    expect(ruim.body.message).toMatch(/xls/);
  });
});
