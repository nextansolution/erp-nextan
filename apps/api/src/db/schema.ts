import { sql } from 'drizzle-orm';
import {
  AnyPgColumn,
  customType,
  bigint,
  bigserial,
  boolean,
  date,
  integer,
  index,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

/**
 * Regra de ouro: toda tabela de negócio tem `empresa_id` e fica protegida por
 * Row-Level Security (ver migração 0001_rls.sql). A única exceção é `usuarios`,
 * que precisa ser lida antes do login (busca por e-mail).
 */

export const perfilEnum = pgEnum('perfil_usuario', ['ADMIN', 'FINANCEIRO', 'OPERACIONAL', 'LEITURA']);
export const tipoPessoaEnum = pgEnum('tipo_pessoa', ['PF', 'PJ']);
export const situacaoPessoaEnum = pgEnum('situacao_pessoa', ['ATIVO', 'INATIVO', 'INADIMPLENTE']);
export const tipoItemEnum = pgEnum('tipo_item', ['PRODUTO', 'SERVICO']);
export const provedorBancoEnum = pgEnum('provedor_banco', ['CORA', 'C6', 'SIMULADO', 'MANUAL']);
export const periodicidadeEnum = pgEnum('periodicidade', ['MENSAL', 'BIMESTRAL', 'TRIMESTRAL', 'SEMESTRAL', 'ANUAL']);
export const indiceReajusteEnum = pgEnum('indice_reajuste', ['NENHUM', 'IPCA', 'IGPM', 'FIXO']);
export const statusContratoEnum = pgEnum('status_contrato', ['ATIVO', 'SUSPENSO', 'ENCERRADO']);
export const tipoLancamentoEnum = pgEnum('tipo_lancamento', ['RECEBER', 'PAGAR']);
export const origemLancamentoEnum = pgEnum('origem_lancamento', ['CONTRATO', 'AVULSO', 'PEDIDO', 'OS']);
export const statusLancamentoEnum = pgEnum('status_lancamento', ['ABERTO', 'PAGO', 'CANCELADO']);
export const statusCobrancaEnum = pgEnum('status_cobranca', ['PENDENTE', 'EMITIDA', 'PAGA', 'CANCELADA', 'ERRO']);

/** Arquivo guardado no próprio banco (fotos da OS): entra no backup junto com o resto. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/** Ramo da empresa: liga campos próprios do setor (ex.: equipamento e laudo na OS de informática). */
export const segmentoEmpresaEnum = pgEnum('segmento_empresa', ['GERAL', 'INFORMATICA']);

export type CampoObservacao = { id: string; rotulo: string; emOs: boolean; emPedido: boolean; imprimir: boolean };

const criadoEm = () => timestamp('criado_em', { withTimezone: true }).notNull().defaultNow();
const atualizadoEm = () => timestamp('atualizado_em', { withTimezone: true }).notNull().defaultNow();

export const empresas = pgTable('empresas', {
  id: uuid('id').primaryKey().defaultRandom(),
  razaoSocial: varchar('razao_social', { length: 200 }).notNull(),
  nomeFantasia: varchar('nome_fantasia', { length: 200 }),
  cnpj: varchar('cnpj', { length: 14 }).notNull().unique(),
  email: varchar('email', { length: 200 }),
  telefone: varchar('telefone', { length: 20 }),
  segmento: segmentoEmpresaEnum('segmento').notNull().default('GERAL'),
  /** Garantia que já vem preenchida em cada OS nova (dias). */
  garantiaPadraoDias: integer('garantia_padrao_dias'),
  /** Observações que a própria empresa cria (ex.: "Senha do equipamento") e que aparecem na OS e/ou no pedido. */
  camposObservacao: jsonb('campos_observacao').$type<CampoObservacao[]>().notNull().default([]),
  /** Ordem dos campos de texto da OS (equipamento, problema, laudo e observações), arrastada na tela. */
  ordemCamposOs: jsonb('ordem_campos_os').$type<string[]>().notNull().default([]),
  ordemCamposPedido: jsonb('ordem_campos_pedido').$type<string[]>().notNull().default([]),
  /** SIMPLES, SIMPLES_EXCESSO, MEI, PRESUMIDO ou REAL: define os campos fiscais sugeridos. */
  regimeTributario: varchar('regime_tributario', { length: 20 }),
  inscricaoEstadual: varchar('inscricao_estadual', { length: 20 }),
  inscricaoMunicipal: varchar('inscricao_municipal', { length: 20 }),
  /** Endereço e site da empresa: saem no topo da OS/pedido impressos e no PDF. */
  cep: varchar('cep', { length: 8 }),
  logradouro: varchar('logradouro', { length: 200 }),
  numero: varchar('numero', { length: 20 }),
  complemento: varchar('complemento', { length: 100 }),
  bairro: varchar('bairro', { length: 100 }),
  cidade: varchar('cidade', { length: 100 }),
  uf: varchar('uf', { length: 2 }),
  whatsapp: varchar('whatsapp', { length: 20 }),
  site: varchar('site', { length: 200 }),
  /** Plano de IA: quantas mensagens de IA por mês a empresa tem (null = sem limite). Só a NEXTAN (plataforma) altera. */
  iaFranquiaMensal: integer('ia_franquia_mensal'),
  /** Mensagens de pacotes extras compradas e ainda não usadas (não vencem; usadas depois da franquia do mês). */
  iaSaldoExtra: integer('ia_saldo_extra').notNull().default(0),
  /** Módulos que a NEXTAN desligou para esta empresa (ver apps/api/src/modulos/catalogo.ts). Vazio = todos ligados. */
  modulosDesligados: jsonb('modulos_desligados').$type<string[]>().notNull().default([]),
  ativo: boolean('ativo').notNull().default(true),
  criadoEm: criadoEm(),
  atualizadoEm: atualizadoEm(),
});

/** Logo da empresa (PNG ou JPEG), usada no PDF e no e-mail da OS, nas impressões e no e-mail do boleto. Uma por empresa. */
export const empresaLogos = pgTable('empresa_logos', {
  empresaId: uuid('empresa_id')
    .primaryKey()
    .references(() => empresas.id),
  tipoConteudo: varchar('tipo_conteudo', { length: 30 }).notNull(),
  conteudo: bytea('conteudo').notNull(),
  atualizadoEm: atualizadoEm(),
});

export const usuarios = pgTable(
  'usuarios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    nome: varchar('nome', { length: 150 }).notNull(),
    email: varchar('email', { length: 200 }).notNull(),
    senhaHash: text('senha_hash').notNull(),
    perfil: perfilEnum('perfil').notNull().default('OPERACIONAL'),
    /** Celular (só dígitos, com 55 e DDD) de onde o usuário fala com o ERP pelo WhatsApp. */
    whatsapp: varchar('whatsapp', { length: 20 }),
    /** Caixa de e-mail do próprio usuário (mesmo servidor do e-mail da empresa). Vazio = envia pelo e-mail geral. */
    emailEnvio: varchar('email_envio', { length: 200 }),
    emailEnvioSenhaCifrada: text('email_envio_senha_cifrada'),
    ativo: boolean('ativo').notNull().default(true),
    ultimoLoginEm: timestamp('ultimo_login_em', { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('usuarios_email_uq').on(sql`lower(${t.email})`),
    index('usuarios_empresa_idx').on(t.empresaId),
    /** Um celular fala por um usuário só dentro da empresa. */
    uniqueIndex('usuarios_whatsapp_uq').on(t.empresaId, t.whatsapp).where(sql`${t.whatsapp} is not null and ${t.ativo}`),
  ],
);

/** Clientes e fornecedores ficam na mesma tabela: uma empresa pode ser as duas coisas. */
export const pessoas = pgTable(
  'pessoas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    tipoPessoa: tipoPessoaEnum('tipo_pessoa').notNull(),
    /** CPF/CNPJ. Pessoa física pode ficar sem CPF até precisar de boleto. Único por empresa quando preenchido. */
    documento: varchar('documento', { length: 14 }),
    nome: varchar('nome', { length: 200 }).notNull(),
    nomeFantasia: varchar('nome_fantasia', { length: 200 }),
    ehCliente: boolean('eh_cliente').notNull().default(true),
    ehFornecedor: boolean('eh_fornecedor').notNull().default(false),
    ehVendedor: boolean('eh_vendedor').notNull().default(false),
    ehTecnico: boolean('eh_tecnico').notNull().default(false),
    email: varchar('email', { length: 200 }),
    emailCobranca: varchar('email_cobranca', { length: 200 }),
    telefone: varchar('telefone', { length: 20 }),
    whatsapp: varchar('whatsapp', { length: 20 }),
    /** LGPD / Meta: quando e como o cliente aceitou receber mensagens no WhatsApp. */
    whatsappOptinEm: timestamp('whatsapp_optin_em', { withTimezone: true }),
    whatsappOptinOrigem: varchar('whatsapp_optin_origem', { length: 100 }),
    inscricaoEstadual: varchar('inscricao_estadual', { length: 20 }),
    inscricaoMunicipal: varchar('inscricao_municipal', { length: 20 }),
    cep: varchar('cep', { length: 8 }),
    logradouro: varchar('logradouro', { length: 200 }),
    numero: varchar('numero', { length: 20 }),
    complemento: varchar('complemento', { length: 100 }),
    bairro: varchar('bairro', { length: 100 }),
    cidade: varchar('cidade', { length: 100 }),
    uf: varchar('uf', { length: 2 }),
    codigoIbge: varchar('codigo_ibge', { length: 7 }),
    situacao: situacaoPessoaEnum('situacao').notNull().default('ATIVO'),
    /** Banco preferido para cobrar este cliente (se vazio, usa o padrão da empresa). */
    contaCobrancaId: uuid('conta_cobranca_id').references((): AnyPgColumn => contasBancarias.id),
    observacoes: text('observacoes'),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('pessoas_empresa_documento_uq').on(t.empresaId, t.documento),
    index('pessoas_empresa_nome_idx').on(t.empresaId, t.nome),
  ],
);

export const itens = pgTable(
  'itens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    codigo: varchar('codigo', { length: 40 }).notNull(),
    descricao: varchar('descricao', { length: 200 }).notNull(),
    tipo: tipoItemEnum('tipo').notNull(),
    unidade: varchar('unidade', { length: 10 }).notNull().default('UN'),
    preco: numeric('preco', { precision: 14, scale: 2 }).notNull().default('0'),
    /** Dados fiscais já previstos para a NF-e / NFS-e (fase seguinte). */
    ncm: varchar('ncm', { length: 8 }),
    /** Código de barras (GTIN/EAN). Sem código de barras a nota leva "SEM GTIN". */
    gtin: varchar('gtin', { length: 14 }),
    cest: varchar('cest', { length: 7 }),
    codigoServico: varchar('codigo_servico', { length: 10 }),
    /** Nomenclatura Brasileira de Serviços (NFS-e nacional). */
    nbs: varchar('nbs', { length: 9 }),
    /** Perfil fiscal (tributação). Vazio = o perfil padrão do tipo. */
    perfilFiscalId: uuid('perfil_fiscal_id').references(() => perfisFiscais.id),
    observacoes: text('observacoes'),
    ativo: boolean('ativo').notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex('itens_empresa_codigo_uq').on(t.empresaId, t.codigo)],
);

/**
 * Perfil fiscal: a tributação que se repete em vários produtos (ICMS, PIS/COFINS, IPI,
 * IBS/CBS da reforma). O produto só aponta para o perfil e informa NCM/CEST/GTIN.
 */
export const perfisFiscais = pgTable(
  'perfis_fiscais',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    nome: varchar('nome', { length: 100 }).notNull(),
    tipo: tipoItemEnum('tipo').notNull(),
    /** O perfil padrão do tipo entra sozinho nos produtos/serviços novos. */
    padrao: boolean('padrao').notNull().default(false),
    origem: varchar('origem', { length: 1 }).notNull().default('0'),
    cfopEstadual: varchar('cfop_estadual', { length: 4 }),
    cfopInterestadual: varchar('cfop_interestadual', { length: 4 }),
    /** CST do ICMS (regime normal, 2 dígitos) ou CSOSN (Simples, 3 dígitos). */
    icmsCst: varchar('icms_cst', { length: 3 }),
    icmsAliquota: numeric('icms_aliquota', { precision: 5, scale: 2 }),
    pisCst: varchar('pis_cst', { length: 2 }),
    pisAliquota: numeric('pis_aliquota', { precision: 6, scale: 4 }),
    cofinsCst: varchar('cofins_cst', { length: 2 }),
    cofinsAliquota: numeric('cofins_aliquota', { precision: 6, scale: 4 }),
    ipiCst: varchar('ipi_cst', { length: 2 }),
    ipiAliquota: numeric('ipi_aliquota', { precision: 5, scale: 2 }),
    ipiEnquadramento: varchar('ipi_enquadramento', { length: 3 }),
    /** ISS (serviços). */
    issAliquota: numeric('iss_aliquota', { precision: 5, scale: 2 }),
    /** Reforma tributária: classificação de 6 dígitos; os 3 primeiros são o CST do IBS/CBS. */
    cClassTrib: varchar('c_class_trib', { length: 6 }),
    ibsCbsCst: varchar('ibs_cbs_cst', { length: 3 }),
    /** Sugerido pelo ERP até alguém (o contador) conferir e marcar como conferido. */
    conferido: boolean('conferido').notNull().default(false),
    observacoes: text('observacoes'),
    ativo: boolean('ativo').notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index('perfis_fiscais_empresa_idx').on(t.empresaId)],
);

export const auditoria = pgTable(
  'auditoria',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    usuarioId: uuid('usuario_id'),
    acao: varchar('acao', { length: 30 }).notNull(),
    entidade: varchar('entidade', { length: 50 }).notNull(),
    entidadeId: varchar('entidade_id', { length: 64 }),
    antes: jsonb('antes'),
    depois: jsonb('depois'),
    criadoEm: criadoEm(),
  },
  (t) => [index('auditoria_empresa_data_idx').on(t.empresaId, t.criadoEm)],
);

/** Contas bancárias usadas para cobrar (Cora, C6...). Credenciais ficam cifradas. */
export const contasBancarias = pgTable(
  'contas_bancarias',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    nome: varchar('nome', { length: 100 }).notNull(),
    provedor: provedorBancoEnum('provedor').notNull(),
    agencia: varchar('agencia', { length: 10 }),
    conta: varchar('conta', { length: 20 }),
    /** JSON cifrado (AES-256-GCM) com client id, segredo, certificado etc. */
    credenciaisCifradas: text('credenciais_cifradas'),
    ambiente: varchar('ambiente', { length: 12 }).notNull().default('homologacao'),
    /** Segredo que compõe a URL do webhook desta conta. */
    webhookToken: varchar('webhook_token', { length: 64 }).notNull(),
    padrao: boolean('padrao').notNull().default(false),
    ativo: boolean('ativo').notNull().default(true),
    /** Regras padrão de cobrança: multa (%), juros ao mês (%). */
    multaPercentual: numeric('multa_percentual', { precision: 5, scale: 2 }).notNull().default('2'),
    jurosMesPercentual: numeric('juros_mes_percentual', { precision: 5, scale: 2 }).notNull().default('1'),
    /** Chave Pix desta conta, para o QR code de Pix na OS/pedido (nome e cidade de quem recebe vão no código). */
    chavePix: varchar('chave_pix', { length: 77 }),
    pixNome: varchar('pix_nome', { length: 25 }),
    pixCidade: varchar('pix_cidade', { length: 15 }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex('contas_bancarias_padrao_uq').on(t.empresaId).where(sql`${t.padrao} and ${t.ativo}`)],
);

/**
 * Meios de pagamento que a empresa configura (ex.: "7/14/21 no boleto"): forma e prazos
 * em dias, contados da data do faturamento. Na OS/pedido, escolher um gera as parcelas.
 */
export const meiosPagamento = pgTable(
  'meios_pagamento',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    nome: varchar('nome', { length: 100 }).notNull(),
    /** PIX, BOLETO, CARTAO_CREDITO, CARTAO_DEBITO, DINHEIRO, TRANSFERENCIA, OUTRO. */
    forma: varchar('forma', { length: 20 }).notNull().default('BOLETO'),
    /** Prazo de cada parcela em dias (0 = no dia, entrada). Ex.: [7, 14, 21]. */
    dias: jsonb('dias').$type<number[]>().notNull().default([0]),
    ativo: boolean('ativo').notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [index('meios_pagamento_empresa_idx').on(t.empresaId)],
);

export const contratos = pgTable(
  'contratos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    numero: integer('numero').notNull(),
    clienteId: uuid('cliente_id').notNull().references(() => pessoas.id),
    descricao: varchar('descricao', { length: 200 }).notNull(),
    dataInicio: date('data_inicio').notNull(),
    dataFim: date('data_fim'),
    diaVencimento: integer('dia_vencimento').notNull(),
    periodicidade: periodicidadeEnum('periodicidade').notNull().default('MENSAL'),
    /** Cobra só os dias usados no primeiro mês. */
    cobrarProporcional: boolean('cobrar_proporcional').notNull().default(true),
    indiceReajuste: indiceReajusteEnum('indice_reajuste').notNull().default('NENHUM'),
    percentualFixo: numeric('percentual_fixo', { precision: 6, scale: 3 }),
    proximoReajuste: date('proximo_reajuste'),
    /** Banco deste contrato (se vazio, usa o do cliente e depois o da empresa). */
    contaCobrancaId: uuid('conta_cobranca_id').references(() => contasBancarias.id),
    /** Dias de atraso para suspender automaticamente (vazio = não suspende). */
    diasParaSuspensao: integer('dias_para_suspensao'),
    /** Nota fiscal que sai junto com o boleto da mensalidade: NENHUMA, NFSE, NFE ou NFCE. */
    notaFiscal: varchar('nota_fiscal', { length: 10 }).notNull().default('NENHUMA'),
    status: statusContratoEnum('status').notNull().default('ATIVO'),
    observacoes: text('observacoes'),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex('contratos_empresa_numero_uq').on(t.empresaId, t.numero), index('contratos_cliente_idx').on(t.clienteId)],
);

export const contratoItens = pgTable('contrato_itens', {
  id: uuid('id').primaryKey().defaultRandom(),
  empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
  contratoId: uuid('contrato_id')
    .notNull()
    .references(() => contratos.id, { onDelete: 'cascade' }),
  itemId: uuid('item_id').references(() => itens.id),
  descricao: varchar('descricao', { length: 200 }).notNull(),
  quantidade: numeric('quantidade', { precision: 12, scale: 3 }).notNull().default('1'),
  valorUnitario: numeric('valor_unitario', { precision: 14, scale: 2 }).notNull(),
});

/** Parcela a receber ou a pagar. Contratos, pedidos e OS só geram lançamentos. */
export const lancamentos = pgTable(
  'lancamentos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    tipo: tipoLancamentoEnum('tipo').notNull(),
    origem: origemLancamentoEnum('origem').notNull(),
    contratoId: uuid('contrato_id').references(() => contratos.id),
    /** Mês de referência (dia 1) para lançamentos de contrato. */
    competencia: date('competencia'),
    pessoaId: uuid('pessoa_id')
      .notNull()
      .references(() => pessoas.id),
    descricao: varchar('descricao', { length: 300 }).notNull(),
    valor: numeric('valor', { precision: 14, scale: 2 }).notNull(),
    vencimento: date('vencimento').notNull(),
    status: statusLancamentoEnum('status').notNull().default('ABERTO'),
    valorPago: numeric('valor_pago', { precision: 14, scale: 2 }),
    pagoEm: date('pago_em'),
    categoria: varchar('categoria', { length: 80 }),
    contaBancariaId: uuid('conta_bancaria_id').references(() => contasBancarias.id),
    /** Nº da nota/boleto do fornecedor. */
    documento: varchar('documento', { length: 60 }),
    /** Linha digitável/código de barras do boleto a pagar. */
    codigoBarras: varchar('codigo_barras', { length: 60 }),
    observacoes: text('observacoes'),
    /** Parcelamento: as parcelas de uma mesma compra/despesa compartilham o grupo. */
    grupoId: uuid('grupo_id'),
    /** Id da OS ou do pedido que gerou o lançamento (origem OS/PEDIDO). */
    origemId: uuid('origem_id'),
    parcela: integer('parcela'),
    totalParcelas: integer('total_parcelas'),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('lancamentos_contrato_competencia_uq').on(t.contratoId, t.competencia),
    index('lancamentos_empresa_venc_idx').on(t.empresaId, t.status, t.vencimento),
  ],
);

/** Boleto/Pix emitido num banco para um lançamento. */
export const cobrancas = pgTable(
  'cobrancas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    lancamentoId: uuid('lancamento_id')
      .notNull()
      .references(() => lancamentos.id),
    contaBancariaId: uuid('conta_bancaria_id')
      .notNull()
      .references(() => contasBancarias.id),
    provedor: provedorBancoEnum('provedor').notNull(),
    idExterno: varchar('id_externo', { length: 100 }),
    valor: numeric('valor', { precision: 14, scale: 2 }).notNull(),
    vencimento: date('vencimento').notNull(),
    linhaDigitavel: varchar('linha_digitavel', { length: 60 }),
    codigoBarras: varchar('codigo_barras', { length: 60 }),
    pixCopiaCola: text('pix_copia_cola'),
    urlPdf: text('url_pdf'),
    status: statusCobrancaEnum('status').notNull().default('PENDENTE'),
    valorPago: numeric('valor_pago', { precision: 14, scale: 2 }),
    pagoEm: date('pago_em'),
    erro: text('erro'),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('cobrancas_provedor_externo_uq').on(t.contaBancariaId, t.idExterno),
    index('cobrancas_lancamento_idx').on(t.lancamentoId),
  ],
);

/** Todo aviso recebido dos bancos fica guardado (idempotência e investigação). */
export const webhookEventos = pgTable(
  'webhook_eventos',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    contaBancariaId: uuid('conta_bancaria_id').notNull(),
    chave: varchar('chave', { length: 200 }).notNull(),
    payload: jsonb('payload').notNull(),
    resultado: varchar('resultado', { length: 200 }),
    criadoEm: criadoEm(),
  },
  (t) => [uniqueIndex('webhook_eventos_chave_uq').on(t.contaBancariaId, t.chave)],
);

/**
 * Caixa de e-mail da empresa (hospedagem/cPanel): o ERP envia pelo SMTP e lê as
 * respostas dos clientes pelo IMAP. Uma por empresa. A senha fica cifrada.
 */
export const contasEmail = pgTable(
  'contas_email',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    nomeRemetente: varchar('nome_remetente', { length: 150 }).notNull(),
    endereco: varchar('endereco', { length: 200 }).notNull(),
    usuario: varchar('usuario', { length: 200 }).notNull(),
    senhaCifrada: text('senha_cifrada'),
    smtpHost: varchar('smtp_host', { length: 200 }).notNull(),
    smtpPorta: integer('smtp_porta').notNull().default(465),
    smtpSeguro: boolean('smtp_seguro').notNull().default(true),
    /** Vazio = não lê respostas. */
    imapHost: varchar('imap_host', { length: 200 }),
    imapPorta: integer('imap_porta').notNull().default(993),
    imapSeguro: boolean('imap_seguro').notNull().default(true),
    pastaEntrada: varchar('pasta_entrada', { length: 100 }).notNull().default('INBOX'),
    /** Onde guardar uma cópia do que o ERP envia (ex.: INBOX.Sent no cPanel). Vazio = não guarda. */
    pastaEnviados: varchar('pasta_enviados', { length: 100 }),
    /** Manda o boleto sozinho quando ele é emitido. */
    enviarBoletoAutomatico: boolean('enviar_boleto_automatico').notNull().default(true),
    /** Até onde a caixa de entrada já foi lida (IMAP UID e UIDVALIDITY). */
    imapUltimoUid: bigint('imap_ultimo_uid', { mode: 'number' }),
    imapUidValidity: bigint('imap_uid_validity', { mode: 'number' }),
    ultimaLeituraEm: timestamp('ultima_leitura_em', { withTimezone: true }),
    ultimoErro: text('ultimo_erro'),
    ativo: boolean('ativo').notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex('contas_email_empresa_uq').on(t.empresaId)],
);

export const canalMensagemEnum = pgEnum('canal_mensagem', ['EMAIL', 'WHATSAPP']);
export const direcaoMensagemEnum = pgEnum('direcao_mensagem', ['SAIDA', 'ENTRADA']);
export const statusMensagemEnum = pgEnum('status_mensagem', ['PENDENTE', 'ENVIADA', 'ERRO', 'SEM_DESTINATARIO', 'RECEBIDA', 'DEVOLVIDA']);

/**
 * Histórico de conversas com o cliente: boletos enviados, respostas recebidas e
 * respostas dadas pelo ERP. E-mail agora, WhatsApp na Fase 3.
 */
export const mensagens = pgTable(
  'mensagens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    pessoaId: uuid('pessoa_id')
      .notNull()
      .references(() => pessoas.id),
    lancamentoId: uuid('lancamento_id').references(() => lancamentos.id),
    cobrancaId: uuid('cobranca_id').references(() => cobrancas.id),
    /** OS de onde o e-mail saiu (aparece na própria OS). */
    osId: uuid('os_id').references((): AnyPgColumn => ordensServico.id),
    canal: canalMensagemEnum('canal').notNull(),
    direcao: direcaoMensagemEnum('direcao').notNull(),
    status: statusMensagemEnum('status').notNull(),
    de: varchar('de', { length: 300 }),
    /** Endereços separados por vírgula. */
    para: varchar('para', { length: 600 }),
    assunto: varchar('assunto', { length: 300 }),
    /** Só texto: HTML de e-mail recebido nunca é exibido no ERP. */
    texto: text('texto'),
    /** Cabeçalhos que costuram a conversa (Message-ID, In-Reply-To, References). */
    idMensagem: varchar('id_mensagem', { length: 300 }),
    emRespostaA: varchar('em_resposta_a', { length: 300 }),
    referencias: text('referencias'),
    /** Mensagem do ERP a que esta responde. */
    respostaDeId: uuid('resposta_de_id').references((): AnyPgColumn => mensagens.id),
    erro: text('erro'),
    /** Vazio = enviada pelo sistema. */
    usuarioId: uuid('usuario_id').references(() => usuarios.id),
    /** Mensagens recebidas: quando alguém abriu. Vazio = não lida (gera o aviso). */
    lidaEm: timestamp('lida_em', { withTimezone: true }),
    lidaPor: uuid('lida_por').references(() => usuarios.id),
    /** Mensagens enviadas: código da imagem invisível que avisa quando o cliente abre o e-mail (começa pelo id da empresa). */
    rastreio: varchar('rastreio', { length: 100 }),
    /** Primeira vez que o e-mail foi aberto (imagem carregada) e quantas vezes. */
    abertaEm: timestamp('aberta_em', { withTimezone: true }),
    aberturas: integer('aberturas').notNull().default(0),
    /** O cliente mandou a confirmação de leitura (o programa dele pergunta antes). */
    leituraConfirmadaEm: timestamp('leitura_confirmada_em', { withTimezone: true }),
    /** Quando o servidor do cliente devolveu o e-mail (endereço não existe, caixa cheia...). */
    devolvidaEm: timestamp('devolvida_em', { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('mensagens_empresa_id_mensagem_uq').on(t.empresaId, t.idMensagem),
    index('mensagens_pessoa_idx').on(t.empresaId, t.pessoaId, t.criadoEm),
    index('mensagens_lancamento_idx').on(t.lancamentoId),
    index('mensagens_rastreio_idx').on(t.rastreio),
    index('mensagens_os_idx').on(t.osId),
    index('mensagens_enviadas_idx').on(t.empresaId, t.direcao, t.criadoEm),
    index('mensagens_nao_lidas_idx').on(t.empresaId).where(sql`${t.direcao} = 'ENTRADA' and ${t.lidaEm} is null`),
  ],
);

export type Perfil = (typeof perfilEnum.enumValues)[number];

/**
 * Variação mensal dos índices de reajuste (IPCA, IGP-M), copiada do Banco Central.
 * Dado público e igual para todas as empresas: por isso não tem empresa_id nem RLS.
 */
export const indicesMensais = pgTable(
  'indices_mensais',
  {
    indice: indiceReajusteEnum('indice').notNull(),
    /** Mês de referência (dia 1). */
    mes: date('mes').notNull(),
    /** Variação do mês em %, como publicada (ex.: 0.3900). */
    percentual: numeric('percentual', { precision: 9, scale: 4 }).notNull(),
    criadoEm: criadoEm(),
  },
  (t) => [primaryKey({ columns: [t.indice, t.mes] })],
);

/** Histórico de reajustes aplicados aos contratos. */
export const reajustes = pgTable(
  'reajustes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    contratoId: uuid('contrato_id')
      .notNull()
      .references(() => contratos.id),
    /** Data de aniversário do reajuste (o antigo proximo_reajuste do contrato). */
    dataBase: date('data_base').notNull(),
    /** IPCA, IGPM, FIXO ou MANUAL (percentual digitado). */
    origem: varchar('origem', { length: 10 }).notNull(),
    /** Primeiro e último mês do índice acumulado (vazio para FIXO/MANUAL). */
    periodoInicio: date('periodo_inicio'),
    periodoFim: date('periodo_fim'),
    percentual: numeric('percentual', { precision: 9, scale: 4 }).notNull(),
    valorAnterior: numeric('valor_anterior', { precision: 14, scale: 2 }).notNull(),
    valorNovo: numeric('valor_novo', { precision: 14, scale: 2 }).notNull(),
    usuarioId: uuid('usuario_id').references(() => usuarios.id),
    criadoEm: criadoEm(),
  },
  (t) => [index('reajustes_contrato_idx').on(t.contratoId)],
);

export const statusOsEnum = pgEnum('status_os', ['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA', 'FATURADA', 'CANCELADA', 'AGRUPADA']);
export const prioridadeEnum = pgEnum('prioridade', ['BAIXA', 'NORMAL', 'ALTA', 'URGENTE']);

/** Ordem de serviço: atendimento ao cliente, do chamado ao faturamento. */
export const ordensServico = pgTable(
  'ordens_servico',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    numero: integer('numero').notNull(),
    clienteId: uuid('cliente_id')
      .notNull()
      .references(() => pessoas.id),
    /** Contrato do cliente ao qual o atendimento se refere (opcional). */
    contratoId: uuid('contrato_id').references(() => contratos.id),
    status: statusOsEnum('status').notNull().default('ABERTA'),
    /** Ainda é só um orçamento (o cliente não aprovou): sai impressa e no e-mail como "Orçamento". */
    orcamento: boolean('orcamento').notNull().default(false),
    prioridade: prioridadeEnum('prioridade').notNull().default('NORMAL'),
    /** Data da OS: começa como hoje, mas pode ser mudada (ex.: OS lançada depois). */
    dataAbertura: date('data_abertura').notNull().default(sql`(now() at time zone 'America/Sao_Paulo')::date`),
    /** O que o cliente pediu ou relatou (o "problema"). */
    solicitacao: text('solicitacao').notNull(),
    /** O que foi feito (laudo técnico). */
    solucao: text('solucao'),
    tecnicoId: uuid('tecnico_id').references(() => usuarios.id),
    /** Data de entrega combinada com o cliente. */
    previsao: date('previsao'),
    condicaoPagamento: varchar('condicao_pagamento', { length: 200 }),
    /** Meio de pagamento configurado; sem ele, as datas escolhidas no calendário (vencimentos). */
    meioPagamentoId: uuid('meio_pagamento_id').references(() => meiosPagamento.id),
    vencimentos: jsonb('vencimentos').$type<string[]>(),
    garantiaDias: integer('garantia_dias'),
    /** Equipamentos deixados pelo cliente (empresas de informática), em texto livre. */
    equipamento: text('equipamento'),
    /** Respostas das observações criadas pela empresa: { idDoCampo: texto }. */
    observacoesExtras: jsonb('observacoes_extras').$type<Record<string, string>>().notNull().default({}),
    concluidaEm: timestamp('concluida_em', { withTimezone: true }),
    /** Excluída pelo administrador: some das listas, mas continua no banco (nada é apagado de verdade). */
    excluidaEm: timestamp('excluida_em', { withTimezone: true }),
    /** OS nova que juntou esta (situação AGRUPADA): a original fica guardada como estava. */
    agrupadaNaOsId: uuid('agrupada_na_os_id').references((): AnyPgColumn => ordensServico.id),
    /** Situação que a OS tinha antes de ser agrupada: volta para ela se o agrupamento for desfeito. */
    statusAntesAgrupar: statusOsEnum('status_antes_agrupar'),
    desconto: numeric('desconto', { precision: 14, scale: 2 }).notNull().default('0'),
    observacoes: text('observacoes'),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex('os_empresa_numero_uq').on(t.empresaId, t.numero), index('os_cliente_idx').on(t.clienteId), index('os_status_idx').on(t.empresaId, t.status)],
);

export const osItens = pgTable('os_itens', {
  id: uuid('id').primaryKey().defaultRandom(),
  empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
  osId: uuid('os_id')
    .notNull()
    .references(() => ordensServico.id, { onDelete: 'cascade' }),
  itemId: uuid('item_id').references(() => itens.id),
  /** Serviço (mão de obra) ou produto (peça): separa os totais da OS. */
  tipo: tipoItemEnum('tipo').notNull().default('SERVICO'),
  descricao: varchar('descricao', { length: 200 }).notNull(),
  quantidade: numeric('quantidade', { precision: 12, scale: 3 }).notNull().default('1'),
  valorUnitario: numeric('valor_unitario', { precision: 14, scale: 2 }).notNull(),
});

/** Fotos anexadas à OS (equipamento na chegada, defeito, serviço pronto). */
export const osAnexos = pgTable(
  'os_anexos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    osId: uuid('os_id')
      .notNull()
      .references(() => ordensServico.id, { onDelete: 'cascade' }),
    nome: varchar('nome', { length: 200 }).notNull(),
    tipoConteudo: varchar('tipo_conteudo', { length: 50 }).notNull(),
    tamanho: integer('tamanho').notNull(),
    conteudo: bytea('conteudo').notNull(),
    usuarioId: uuid('usuario_id').references(() => usuarios.id),
    criadoEm: criadoEm(),
  },
  (t) => [index('os_anexos_os_idx').on(t.osId)],
);

export const statusPedidoEnum = pgEnum('status_pedido', ['ORCAMENTO', 'APROVADO', 'FATURADO', 'CANCELADO']);

/** Pedido de venda: nasce como orçamento, é aprovado pelo cliente e faturado. */
export const pedidos = pgTable(
  'pedidos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    numero: integer('numero').notNull(),
    clienteId: uuid('cliente_id')
      .notNull()
      .references(() => pessoas.id),
    vendedorId: uuid('vendedor_id').references(() => usuarios.id),
    status: statusPedidoEnum('status').notNull().default('ORCAMENTO'),
    /** Até quando o orçamento vale. */
    validade: date('validade'),
    previsaoEntrega: date('previsao_entrega'),
    /** Texto livre combinado com o cliente, ex.: "30/60/90 no boleto". */
    condicaoPagamento: varchar('condicao_pagamento', { length: 200 }),
    /** Meio de pagamento configurado; sem ele, as datas escolhidas no calendário (vencimentos). */
    meioPagamentoId: uuid('meio_pagamento_id').references(() => meiosPagamento.id),
    vencimentos: jsonb('vencimentos').$type<string[]>(),
    desconto: numeric('desconto', { precision: 14, scale: 2 }).notNull().default('0'),
    frete: numeric('frete', { precision: 14, scale: 2 }).notNull().default('0'),
    observacoesExtras: jsonb('observacoes_extras').$type<Record<string, string>>().notNull().default({}),
    observacoes: text('observacoes'),
    aprovadoEm: timestamp('aprovado_em', { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex('pedidos_empresa_numero_uq').on(t.empresaId, t.numero), index('pedidos_cliente_idx').on(t.clienteId), index('pedidos_status_idx').on(t.empresaId, t.status)],
);

export const pedidoItens = pgTable('pedido_itens', {
  id: uuid('id').primaryKey().defaultRandom(),
  empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
  pedidoId: uuid('pedido_id')
    .notNull()
    .references(() => pedidos.id, { onDelete: 'cascade' }),
  itemId: uuid('item_id').references(() => itens.id),
  descricao: varchar('descricao', { length: 200 }).notNull(),
  quantidade: numeric('quantidade', { precision: 12, scale: 3 }).notNull().default('1'),
  valorUnitario: numeric('valor_unitario', { precision: 14, scale: 2 }).notNull(),
});

/**
 * NFS-e no padrão nacional (nfse.gov.br): dados fiscais da empresa e o certificado A1.
 * Uma por empresa. O certificado (.pfx e senha) fica cifrado e nunca volta para a tela.
 */
export const configNfse = pgTable(
  'config_nfse',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    /** homologacao = produção restrita do governo (nota sem valor fiscal); producao = nota de verdade. */
    ambiente: varchar('ambiente', { length: 12 }).notNull().default('homologacao'),
    /** JSON cifrado { pfx (base64), senha }. */
    certificadoCifrado: text('certificado_cifrado'),
    certificadoTitular: varchar('certificado_titular', { length: 200 }),
    certificadoDocumento: varchar('certificado_documento', { length: 14 }),
    certificadoValidade: timestamp('certificado_validade', { withTimezone: true }),
    inscricaoMunicipal: varchar('inscricao_municipal', { length: 15 }),
    /** Município da empresa (código IBGE, 7 dígitos): onde a nota é emitida. */
    codigoMunicipio: varchar('codigo_municipio', { length: 7 }),
    cidade: varchar('cidade', { length: 100 }),
    uf: varchar('uf', { length: 2 }),
    /** Simples Nacional: 1 não optante, 2 MEI, 3 ME/EPP. */
    opcaoSimples: varchar('opcao_simples', { length: 1 }).notNull().default('3'),
    /** ME/EPP (regApTribSN): 1 tudo pelo Simples, 2 federais pelo Simples e ISS por fora, 3 tudo por fora. */
    regimeApuracaoSimples: varchar('regime_apuracao_simples', { length: 1 }).default('1'),
    /** Regime especial de tributação municipal (0 = nenhum). */
    regimeEspecial: varchar('regime_especial', { length: 1 }).notNull().default('0'),
    /** Código de tributação nacional (cTribNac, 6 dígitos) usado quando o serviço não tem o seu. */
    codigoTributacao: varchar('codigo_tributacao', { length: 6 }),
    /** Código NBS do serviço (opcional, 9 dígitos). */
    codigoNbs: varchar('codigo_nbs', { length: 9 }),
    /** Alíquota do ISS (%). Vazio = a prefeitura calcula pela tabela dela. */
    aliquotaIss: numeric('aliquota_iss', { precision: 4, scale: 2 }),
    /** % aproximado de tributos no Simples (pTotTribSN). Vazio = não informa (indTotTrib = 0). */
    percentualTributosSimples: numeric('percentual_tributos_simples', { precision: 5, scale: 2 }),
    /** ISS retido pelo tomador (cliente). */
    issRetido: boolean('iss_retido').notNull().default(false),
    serie: varchar('serie', { length: 5 }).notNull().default('1'),
    /** Próximo número de DPS (cada ambiente tem a sua sequência). */
    proximoNumeroHomologacao: integer('proximo_numero_homologacao').notNull().default(1),
    proximoNumeroProducao: integer('proximo_numero_producao').notNull().default(1),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex('config_nfse_empresa_uq').on(t.empresaId)],
);

export const statusNotaEnum = pgEnum('status_nota', ['PENDENTE', 'EMITIDA', 'ERRO', 'CANCELADA']);

/** NFS-e emitidas (ou tentadas). O XML assinado e o XML da nota ficam guardados. */
export const notasServico = pgTable(
  'notas_servico',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    lancamentoId: uuid('lancamento_id').references(() => lancamentos.id),
    contratoId: uuid('contrato_id').references(() => contratos.id),
    /** De onde a nota saiu, para o usuário reconhecer (ex.: "OS 7 · ARIA VERDE", "Contrato · Suporte mensal · Cliente"). */
    documento: varchar('documento', { length: 200 }),
    /** OS de onde a nota saiu (emitida pela tela da OS). */
    osId: uuid('os_id').references(() => ordensServico.id),
    pessoaId: uuid('pessoa_id')
      .notNull()
      .references(() => pessoas.id),
    ambiente: varchar('ambiente', { length: 12 }).notNull(),
    serie: varchar('serie', { length: 5 }).notNull(),
    numeroDps: integer('numero_dps').notNull(),
    idDps: varchar('id_dps', { length: 45 }).notNull(),
    /** Chave de acesso (50 caracteres) e número da NFS-e, devolvidos pelo governo. */
    chaveAcesso: varchar('chave_acesso', { length: 50 }),
    numero: varchar('numero', { length: 13 }),
    valor: numeric('valor', { precision: 14, scale: 2 }).notNull(),
    descricao: text('descricao').notNull(),
    codigoTributacao: varchar('codigo_tributacao', { length: 6 }).notNull(),
    status: statusNotaEnum('status').notNull().default('PENDENTE'),
    erro: text('erro'),
    xmlDps: text('xml_dps'),
    xmlNfse: text('xml_nfse'),
    emitidaEm: timestamp('emitida_em', { withTimezone: true }),
    canceladaEm: timestamp('cancelada_em', { withTimezone: true }),
    motivoCancelamento: text('motivo_cancelamento'),
    usuarioId: uuid('usuario_id').references(() => usuarios.id),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    uniqueIndex('notas_servico_dps_uq').on(t.empresaId, t.ambiente, t.serie, t.numeroDps),
    /** Uma nota viva por parcela: evita nota em dobro se a rotina rodar duas vezes. */
    uniqueIndex('notas_servico_lancamento_viva_uq').on(t.lancamentoId, t.ambiente).where(sql`${t.status} in ('PENDENTE', 'EMITIDA')`),
    /** Uma nota viva por OS. */
    uniqueIndex('notas_servico_os_viva_uq').on(t.osId, t.ambiente).where(sql`${t.status} in ('PENDENTE', 'EMITIDA')`),
    index('notas_servico_empresa_idx').on(t.empresaId, t.criadoEm),
  ],
);

/**
 * Número de WhatsApp da empresa na Cloud API oficial da Meta. Uma por empresa.
 * O token de acesso e o segredo do app ficam cifrados.
 */
export const contasWhatsapp = pgTable(
  'contas_whatsapp',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    /** Identificação do número na Meta (Phone number ID) e da conta (WhatsApp Business Account ID). */
    phoneNumberId: varchar('phone_number_id', { length: 40 }).notNull(),
    wabaId: varchar('waba_id', { length: 40 }),
    /** Número como aparece para o cliente, só para mostrar na tela. */
    numeroExibicao: varchar('numero_exibicao', { length: 30 }),
    /** { token, appSecret } cifrados. */
    credenciaisCifradas: text('credenciais_cifradas'),
    /** Vai na URL do webhook e é o "Verify token" que se cola na Meta. */
    webhookToken: varchar('webhook_token', { length: 64 }).notNull(),
    /** Modelo de mensagem aprovado na Meta para mandar boleto fora da janela de 24 h. Vazio = só dentro da janela. */
    modeloBoleto: varchar('modelo_boleto', { length: 120 }),
    modeloIdioma: varchar('modelo_idioma', { length: 10 }).notNull().default('pt_BR'),
    /** Modelo aprovado na Meta para o aviso da agenda fora da janela de 24 h ({{1}} compromisso, {{2}} quando, {{3}} onde/cliente). */
    modeloAgenda: varchar('modelo_agenda', { length: 120 }),
    ultimoErro: text('ultimo_erro'),
    ativo: boolean('ativo').notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex('contas_whatsapp_empresa_uq').on(t.empresaId)],
);

export const direcaoWhatsappEnum = pgEnum('direcao_whatsapp', ['ENTRADA', 'SAIDA']);

/**
 * Conversa da equipe com o ERP pelo WhatsApp (lançar despesa, pedir boleto…).
 * Mensagens com clientes ficam em `mensagens`, no histórico do cliente.
 */
export const whatsappMensagens = pgTable(
  'whatsapp_mensagens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    usuarioId: uuid('usuario_id').references(() => usuarios.id),
    /** Número do outro lado (só dígitos). */
    numero: varchar('numero', { length: 20 }).notNull(),
    direcao: direcaoWhatsappEnum('direcao').notNull(),
    /** texto, audio, imagem, documento, botao, aviso. */
    tipo: varchar('tipo', { length: 20 }).notNull(),
    /** Texto digitado, transcrição do áudio ou legenda da foto. */
    texto: text('texto'),
    /** Id da mensagem na Meta (wamid): evita processar a mesma mensagem duas vezes. */
    idExterno: varchar('id_externo', { length: 200 }),
    erro: text('erro'),
    criadoEm: criadoEm(),
  },
  (t) => [
    uniqueIndex('whatsapp_mensagens_externo_uq').on(t.empresaId, t.idExterno),
    index('whatsapp_mensagens_numero_idx').on(t.empresaId, t.numero, t.criadoEm),
  ],
);

export const statusPendenciaEnum = pgEnum('status_pendencia', ['AGUARDANDO', 'CONFIRMADA', 'CANCELADA', 'EXPIRADA', 'ERRO']);

/**
 * Ação que o assistente montou pelo WhatsApp e que só é executada quando o usuário
 * toca em Confirmar (regra: IA nunca age sem confirmação humana).
 */
export const whatsappPendencias = pgTable(
  'whatsapp_pendencias',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    usuarioId: uuid('usuario_id')
      .notNull()
      .references(() => usuarios.id),
    tipo: varchar('tipo', { length: 30 }).notNull(),
    titulo: varchar('titulo', { length: 300 }).notNull(),
    detalhes: jsonb('detalhes').$type<string[]>().notNull(),
    /** A mesma requisição que a tela faria ao confirmar (método, caminho e corpo). */
    requisicao: jsonb('requisicao').$type<{ metodo: 'POST'; caminho: string; corpo: Record<string, unknown> }>().notNull(),
    status: statusPendenciaEnum('status').notNull().default('AGUARDANDO'),
    expiraEm: timestamp('expira_em', { withTimezone: true }).notNull(),
    resolvidaEm: timestamp('resolvida_em', { withTimezone: true }),
    resultado: text('resultado'),
    criadoEm: criadoEm(),
  },
  (t) => [index('whatsapp_pendencias_usuario_idx').on(t.empresaId, t.usuarioId, t.status)],
);

export const provedorIaEnum = pgEnum('provedor_ia', ['LOCAL', 'ANTHROPIC']);

/**
 * Qual IA a empresa usa no assistente, no WhatsApp e nas sugestões:
 * LOCAL = modelo aberto gratuito rodando no próprio servidor (Ollama), para testes;
 * ANTHROPIC = Claude pela API oficial, com a chave da empresa guardada cifrada.
 */
export const configIa = pgTable(
  'config_ia',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    provedor: provedorIaEnum('provedor').notNull().default('LOCAL'),
    chaveAnthropicCifrada: text('chave_anthropic_cifrada'),
    modeloAnthropic: varchar('modelo_anthropic', { length: 60 }).notNull().default('claude-opus-5-5'),
    ultimoErro: text('ultimo_erro'),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex('config_ia_empresa_uq').on(t.empresaId)],
);

/**
 * Contabilidade do uso de IA (API da Anthropic): uma linha por "mensagem de IA"
 * (uma pergunta ao assistente, uma mensagem no WhatsApp, uma sugestão fiscal),
 * somando todas as chamadas ao Claude que ela precisou. É a base da franquia do plano.
 */
export const usoIa = pgTable(
  'uso_ia',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    usuarioId: uuid('usuario_id').references(() => usuarios.id),
    /** ASSISTENTE (tela), WHATSAPP ou SUGESTAO_FISCAL. */
    recurso: varchar('recurso', { length: 30 }).notNull(),
    modelo: varchar('modelo', { length: 60 }).notNull(),
    chamadas: integer('chamadas').notNull().default(1),
    tokensEntrada: integer('tokens_entrada').notNull().default(0),
    tokensSaida: integer('tokens_saida').notNull().default(0),
    tokensCacheLeitura: integer('tokens_cache_leitura').notNull().default(0),
    tokensCacheEscrita: integer('tokens_cache_escrita').notNull().default(0),
    /** Custo estimado em dólar pela tabela de preços da Anthropic (a fatura oficial é a do console da Anthropic). */
    custoUsd: numeric('custo_usd', { precision: 12, scale: 6 }).notNull().default('0'),
    /** De onde saiu a mensagem: FRANQUIA do mês, pacote EXTRA ou LIVRE (empresa sem limite). */
    origem: varchar('origem', { length: 10 }).notNull(),
    /** Preenchido quando a chamada falhou no meio (os tokens gastos até ali contam igual). */
    erro: varchar('erro', { length: 300 }),
    criadoEm: criadoEm(),
  },
  (t) => [index('uso_ia_empresa_data_idx').on(t.empresaId, t.criadoEm)],
);

export const statusCompromissoEnum = pgEnum('status_compromisso', ['AGENDADO', 'CONCLUIDO', 'CANCELADO']);

/**
 * Agenda da empresa: reuniões, visitas e compromissos de cada usuário.
 * O responsável recebe o aviso pelo WhatsApp (usuarios.whatsapp) antes do horário.
 */
export const compromissos = pgTable(
  'compromissos',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    titulo: varchar('titulo', { length: 200 }).notNull(),
    descricao: text('descricao'),
    local: varchar('local', { length: 200 }),
    inicio: timestamp('inicio', { withTimezone: true }).notNull(),
    fim: timestamp('fim', { withTimezone: true }).notNull(),
    diaInteiro: boolean('dia_inteiro').notNull().default(false),
    /** Quem vai ao compromisso e recebe o aviso. */
    responsavelId: uuid('responsavel_id')
      .notNull()
      .references(() => usuarios.id),
    /** Cliente ou fornecedor envolvido (opcional). */
    pessoaId: uuid('pessoa_id').references(() => pessoas.id),
    /** Minutos antes do início para avisar no WhatsApp. Vazio = sem aviso. */
    avisoMinutos: integer('aviso_minutos'),
    /** Quando o aviso deve sair (início − aviso, ou o "lembrar em 15 min"). */
    avisoEm: timestamp('aviso_em', { withTimezone: true }),
    avisoEnviadoEm: timestamp('aviso_enviado_em', { withTimezone: true }),
    avisoErro: text('aviso_erro'),
    status: statusCompromissoEnum('status').notNull().default('AGENDADO'),
    /** TELA, ASSISTENTE ou WHATSAPP. */
    origem: varchar('origem', { length: 20 }).notNull().default('TELA'),
    criadoPor: uuid('criado_por').references(() => usuarios.id),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [
    index('compromissos_empresa_inicio_idx').on(t.empresaId, t.inicio),
    index('compromissos_aviso_idx').on(t.avisoEm).where(sql`${t.status} = 'AGENDADO' and ${t.avisoEnviadoEm} is null`),
  ],
);

/** Um registro criado por uma importação, para desfazer e para não importar de novo. */
export interface VinculoImportacao {
  /** pessoa, item, conta_bancaria, contrato, lancamento, os, pedido. */
  e: string;
  id: string;
  /** Chave estável no sistema de origem (ex.: "vhsys:os:12"); vazia em planilha avulsa. */
  k?: string;
}

/**
 * Migrador de dados: cada arquivo enviado (planilha ou backup de outro sistema) vira uma
 * importação. Guarda as planilhas lidas até o usuário confirmar e, depois, o que foi criado.
 */
export const importacoes = pgTable(
  'importacoes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    usuarioId: uuid('usuario_id').references(() => usuarios.id),
    /** PLANILHA (qualquer sistema) ou VHSYS (backup reconhecido). */
    origem: varchar('origem', { length: 20 }).notNull(),
    /** Sistema de onde veio, informado pelo usuário (só dica para a IA). */
    sistema: varchar('sistema', { length: 40 }),
    /** Planilha: o que ela contém (PESSOAS, ITENS, RECEBER, PAGAR). */
    tipo: varchar('tipo', { length: 20 }),
    arquivo: varchar('arquivo', { length: 200 }).notNull(),
    /** ANALISADA (aguardando confirmar), IMPORTADA ou DESFEITA. */
    status: varchar('status', { length: 12 }).notNull().default('ANALISADA'),
    /** As planilhas lidas (cabeçalho + linhas). Limpo depois de importar. */
    tabelas: jsonb('tabelas').$type<{ nome: string; cabecalho: string[]; linhas: string[][] }[]>(),
    /** Planilha: índice da coluna → campo do ERP (null = ignorar). */
    mapeamento: jsonb('mapeamento').$type<(string | null)[]>(),
    /** Como o mapeamento foi feito: IA, AUTOMATICO (pelos títulos) ou MANUAL. */
    mapeadoPor: varchar('mapeado_por', { length: 12 }),
    /** Observação da IA sobre a planilha. */
    notaIa: text('nota_ia'),
    /** Planilha de produtos sem coluna de tipo: PRODUTO ou SERVICO. */
    tipoItem: varchar('tipo_item', { length: 10 }),
    /** Quantos foram criados/pulados por etapa, para o histórico. */
    resumo: jsonb('resumo').$type<Record<string, { novos: number; existentes: number; erros: number }>>(),
    /** Linhas que o usuário desmarcou na prévia ("etapa|arquivo|linha"): ficam de fora. */
    excluidos: jsonb('excluidos').$type<string[]>().notNull().default([]),
    criados: jsonb('criados').$type<VinculoImportacao[]>().notNull().default([]),
    importadaEm: timestamp('importada_em', { withTimezone: true }),
    desfeitaEm: timestamp('desfeita_em', { withTimezone: true }),
    criadoEm: criadoEm(),
  },
  (t) => [index('importacoes_empresa_idx').on(t.empresaId, t.criadoEm)],
);
