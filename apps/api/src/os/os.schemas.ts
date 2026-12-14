import { z } from 'zod';
import { observacoesExtrasSchema } from '../common/observacoes';
import { decimal } from '../contratos/contratos.schemas';
import { camposPagamento } from '../pagamento/pagamento';

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD');
const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => v || null);

export const itemOsSchema = z.object({
  itemId: z.uuid().nullable().optional(),
  tipo: z.enum(['SERVICO', 'PRODUTO']).default('SERVICO'),
  descricao: z.string().trim().min(1, 'Descreva o item').max(200),
  quantidade: decimal(3).default('1.000'),
  valorUnitario: decimal(2),
});

/** Campos sem valor padrão: assim a edição parcial não apaga o que não veio. */
const campos = {
  contratoId: z.uuid().nullable().optional(),
  /** Ainda é orçamento (cliente não aprovou). */
  orcamento: z.boolean(),
  prioridade: z.enum(['BAIXA', 'NORMAL', 'ALTA', 'URGENTE']),
  solicitacao: z.string().trim().min(3, 'Descreva o problema ou o pedido do cliente').max(5000),
  solucao: texto(10000),
  tecnicoId: z.uuid().nullable().optional(),
  /** Data da OS (pode ser corrigida). */
  dataAbertura: dataIso,
  /** Data de entrega combinada. */
  previsao: dataIso.nullable().optional(),
  condicaoPagamento: texto(200),
  ...camposPagamento,
  garantiaDias: z.number().int('Garantia em dias inteiros').min(0, 'Garantia não pode ser negativa').max(3650, 'Garantia de até 10 anos').nullable().optional(),
  equipamento: texto(2000),
  observacoesExtras: observacoesExtrasSchema.optional(),
  desconto: decimal(2),
  /** Só a equipe vê: nunca sai na impressão. */
  observacoes: texto(5000),
  itens: z.array(itemOsSchema).max(200),
};

export const criarOsSchema = z.object({
  ...campos,
  clienteId: z.uuid(),
  dataAbertura: campos.dataAbertura.optional(),
  prioridade: campos.prioridade.default('NORMAL'),
  orcamento: campos.orcamento.default(false),
  desconto: campos.desconto.default('0.00'),
  itens: campos.itens.default([]),
  /** OS que esta junta (agrupamento): ao salvar, elas ficam como "agrupada". */
  agruparIds: z
    .array(z.uuid())
    .min(2, 'Escolha pelo menos duas OS')
    .max(50, 'Agrupe até 50 OS de uma vez')
    .refine((l) => new Set(l).size === l.length, 'OS repetida na lista')
    .optional(),
});
export const alterarOsSchema = z.object(campos).partial();
export type CriarOs = z.infer<typeof criarOsSchema>;
export type AlterarOs = z.infer<typeof alterarOsSchema>;

export const STATUS_OS = ['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA', 'FATURADA', 'CANCELADA', 'AGRUPADA'] as const;
export type StatusOs = (typeof STATUS_OS)[number];

export const mudarStatusSchema = z.object({ status: z.enum(['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA', 'CANCELADA']) });

export const faturarSchema = z
  .object({
  /** Jeito simples: 1º vencimento + N parcelas mensais. */
  vencimento: dataIso.optional(),
  parcelas: z.coerce.number().int().min(1).max(24).default(1),
  /** Ou as datas de cada parcela (do meio de pagamento ou escolhidas no calendário). */
  vencimentos: z
    .array(dataIso)
    .min(1)
    .max(60, 'Até 60 parcelas')
    .transform((l) => [...l].sort())
    .optional(),
  contaBancariaId: z.uuid().nullable().optional(),
  /** Já emite o boleto/Pix no banco escolhido. */
  emitirCobranca: z.boolean().default(false),
})
  .refine((d) => d.vencimento || d.vencimentos?.length, { message: 'Informe o vencimento', path: ['vencimento'] });
export type Faturar = z.infer<typeof faturarSchema>;

export const filtroOsSchema = z.object({
  status: z.enum([...STATUS_OS, 'EM_ABERTO']).optional(),
  clienteId: z.uuid().optional(),
  tecnicoId: z.uuid().optional(),
  busca: z.string().trim().max(100).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(100).default(50),
});
export type FiltroOs = z.infer<typeof filtroOsSchema>;

/** Quais mudanças de status são permitidas (FATURADA só pelo faturamento). */
export const TRANSICOES: Record<StatusOs, StatusOs[]> = {
  ABERTA: ['EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA', 'CANCELADA'],
  EM_ANDAMENTO: ['AGUARDANDO', 'CONCLUIDA', 'CANCELADA'],
  AGUARDANDO: ['EM_ANDAMENTO', 'CONCLUIDA', 'CANCELADA'],
  CONCLUIDA: ['EM_ANDAMENTO'],
  FATURADA: [],
  CANCELADA: [],
  AGRUPADA: [],
};

/** Foto enviada pela tela (já reduzida no navegador), em base64. */
export const anexoSchema = z.object({
  nome: z.string().trim().min(1).max(200),
  conteudoBase64: z.string().min(1).max(8_000_000, 'Imagem grande demais (máx. 5 MB)'),
});
export type NovoAnexo = z.infer<typeof anexoSchema>;

/** Junta várias OS do mesmo cliente numa OS nova. */
export const agruparSchema = z.object({
  ids: z
    .array(z.uuid())
    .min(2, 'Escolha pelo menos duas OS')
    .max(50, 'Agrupe até 50 OS de uma vez')
    .refine((l) => new Set(l).size === l.length, 'OS repetida na lista'),
});
export type Agrupar = z.infer<typeof agruparSchema>;
