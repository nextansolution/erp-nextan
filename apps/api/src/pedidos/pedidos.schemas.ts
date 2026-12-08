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

export const itemPedidoSchema = z.object({
  itemId: z.uuid().nullable().optional(),
  descricao: z.string().trim().min(1, 'Descreva o item').max(200),
  quantidade: decimal(3).default('1.000'),
  valorUnitario: decimal(2),
});

/** Campos sem valor padrão: assim a edição parcial não apaga o que não veio. */
const campos = {
  vendedorId: z.uuid().nullable().optional(),
  validade: dataIso.nullable().optional(),
  previsaoEntrega: dataIso.nullable().optional(),
  condicaoPagamento: texto(200),
  ...camposPagamento,
  desconto: decimal(2),
  frete: decimal(2),
  observacoes: texto(5000),
  observacoesExtras: observacoesExtrasSchema.optional(),
  itens: z.array(itemPedidoSchema).min(1, 'Inclua pelo menos um item').max(200),
};

export const criarPedidoSchema = z.object({
  ...campos,
  clienteId: z.uuid('Escolha o cliente'),
  desconto: campos.desconto.default('0.00'),
  frete: campos.frete.default('0.00'),
});
export const alterarPedidoSchema = z.object(campos).partial();
export type CriarPedido = z.infer<typeof criarPedidoSchema>;
export type AlterarPedido = z.infer<typeof alterarPedidoSchema>;

export const STATUS_PEDIDO = ['ORCAMENTO', 'APROVADO', 'FATURADO', 'CANCELADO'] as const;
export type StatusPedido = (typeof STATUS_PEDIDO)[number];

export const mudarStatusPedidoSchema = z.object({ status: z.enum(['ORCAMENTO', 'APROVADO', 'CANCELADO']) });

/** Quais mudanças de status são permitidas (FATURADO só pelo faturamento). */
export const TRANSICOES_PEDIDO: Record<StatusPedido, StatusPedido[]> = {
  ORCAMENTO: ['APROVADO', 'CANCELADO'],
  APROVADO: ['ORCAMENTO', 'CANCELADO'],
  FATURADO: [],
  CANCELADO: [],
};

export const filtroPedidosSchema = z.object({
  status: z.enum(STATUS_PEDIDO).optional(),
  clienteId: z.uuid().optional(),
  busca: z.string().trim().max(100).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(100).default(50),
});
export type FiltroPedidos = z.infer<typeof filtroPedidosSchema>;
