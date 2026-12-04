import { z } from 'zod';
import { decimal } from '../contratos/contratos.schemas';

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
  descricao: z.string().trim().min(1, 'Descreva o item').max(200),
  quantidade: decimal(3).default('1.000'),
  valorUnitario: decimal(2),
});

/** Campos sem valor padrão: assim a edição parcial não apaga o que não veio. */
const campos = {
  contratoId: z.uuid().nullable().optional(),
  prioridade: z.enum(['BAIXA', 'NORMAL', 'ALTA', 'URGENTE']),
  solicitacao: z.string().trim().min(3, 'Descreva o que o cliente pediu').max(5000),
  solucao: texto(10000),
  tecnicoId: z.uuid().nullable().optional(),
  previsao: dataIso.nullable().optional(),
  desconto: decimal(2),
  observacoes: texto(5000),
  itens: z.array(itemOsSchema).max(200),
};

export const criarOsSchema = z.object({
  ...campos,
  clienteId: z.uuid(),
  prioridade: campos.prioridade.default('NORMAL'),
  desconto: campos.desconto.default('0.00'),
  itens: campos.itens.default([]),
});
export const alterarOsSchema = z.object(campos).partial();
export type CriarOs = z.infer<typeof criarOsSchema>;
export type AlterarOs = z.infer<typeof alterarOsSchema>;

export const STATUS_OS = ['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA', 'FATURADA', 'CANCELADA'] as const;
export type StatusOs = (typeof STATUS_OS)[number];

export const mudarStatusSchema = z.object({ status: z.enum(['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA', 'CANCELADA']) });

export const faturarSchema = z.object({
  vencimento: dataIso,
  parcelas: z.coerce.number().int().min(1).max(24).default(1),
  contaBancariaId: z.uuid().nullable().optional(),
  /** Já emite o boleto/Pix no banco escolhido. */
  emitirCobranca: z.boolean().default(false),
});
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
};
