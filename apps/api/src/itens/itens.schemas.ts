import { z } from 'zod';
import { parcial } from '../common/zod.pipe';

const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const base = z.object({
  codigo: z.string().trim().min(1, 'Informe o código').max(40),
  descricao: z.string().trim().min(2, 'Informe a descrição').max(200),
  tipo: z.enum(['PRODUTO', 'SERVICO']),
  unidade: z.string().trim().min(1).max(10).default('UN'),
  /** Aceita número ou texto ("1.234,56" ou "1234.56"); grava com 2 casas. */
  preco: z
    .union([z.number(), z.string()])
    .transform((v) => (typeof v === 'number' ? v : Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v)))
    .refine((v) => Number.isFinite(v) && v >= 0, 'Preço inválido')
    .transform((v) => v.toFixed(2)),
  ncm: z
    .string()
    .regex(/^\d{8}$/, 'NCM deve ter 8 dígitos')
    .optional()
    .nullable(),
  codigoServico: opcional(10),
  observacoes: opcional(5000),
  ativo: z.boolean().optional(),
});

export const criarItemSchema = base;
export type CriarItem = z.infer<typeof criarItemSchema>;
export const alterarItemSchema = parcial(base);
export type AlterarItem = z.infer<typeof alterarItemSchema>;

export const filtroItensSchema = z.object({
  tipo: z.enum(['PRODUTO', 'SERVICO']).optional(),
  busca: z.string().trim().optional(),
  incluirInativos: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .default(false),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(100).default(20),
});
export type FiltroItens = z.infer<typeof filtroItensSchema>;
