import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  index,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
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

const criadoEm = () => timestamp('criado_em', { withTimezone: true }).notNull().defaultNow();
const atualizadoEm = () => timestamp('atualizado_em', { withTimezone: true }).notNull().defaultNow();

export const empresas = pgTable('empresas', {
  id: uuid('id').primaryKey().defaultRandom(),
  razaoSocial: varchar('razao_social', { length: 200 }).notNull(),
  nomeFantasia: varchar('nome_fantasia', { length: 200 }),
  cnpj: varchar('cnpj', { length: 14 }).notNull().unique(),
  email: varchar('email', { length: 200 }),
  telefone: varchar('telefone', { length: 20 }),
  ativo: boolean('ativo').notNull().default(true),
  criadoEm: criadoEm(),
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
    ativo: boolean('ativo').notNull().default(true),
    ultimoLoginEm: timestamp('ultimo_login_em', { withTimezone: true }),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex('usuarios_email_uq').on(sql`lower(${t.email})`), index('usuarios_empresa_idx').on(t.empresaId)],
);

/** Clientes e fornecedores ficam na mesma tabela: uma empresa pode ser as duas coisas. */
export const pessoas = pgTable(
  'pessoas',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    empresaId: uuid('empresa_id').notNull().references(() => empresas.id),
    tipoPessoa: tipoPessoaEnum('tipo_pessoa').notNull(),
    documento: varchar('documento', { length: 14 }).notNull(),
    nome: varchar('nome', { length: 200 }).notNull(),
    nomeFantasia: varchar('nome_fantasia', { length: 200 }),
    ehCliente: boolean('eh_cliente').notNull().default(true),
    ehFornecedor: boolean('eh_fornecedor').notNull().default(false),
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
    codigoServico: varchar('codigo_servico', { length: 10 }),
    observacoes: text('observacoes'),
    ativo: boolean('ativo').notNull().default(true),
    criadoEm: criadoEm(),
    atualizadoEm: atualizadoEm(),
  },
  (t) => [uniqueIndex('itens_empresa_codigo_uq').on(t.empresaId, t.codigo)],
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

export type Perfil = (typeof perfilEnum.enumValues)[number];
