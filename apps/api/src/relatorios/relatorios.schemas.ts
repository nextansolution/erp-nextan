import { z } from 'zod';

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD');

export const resumoSchema = z.object({
  mes: z.string().regex(/^\d{4}-\d{2}$/, 'Mês no formato AAAA-MM').optional(),
});

export const fluxoSchema = z
  .object({
    de: dataIso.optional(),
    ate: dataIso.optional(),
    agrupar: z.enum(['dia', 'semana', 'mes']).default('mes'),
  })
  .refine((f) => !f.de || !f.ate || f.de <= f.ate, { message: 'Data final antes da inicial', path: ['ate'] });
export type FiltroFluxo = z.infer<typeof fluxoSchema>;

export const agrupadoSchema = z
  .object({
    tipo: z.enum(['RECEBER', 'PAGAR']).default('RECEBER'),
    por: z.enum(['categoria', 'pessoa', 'mes']).default('categoria'),
    situacao: z.enum(['TODOS', 'ABERTO', 'VENCIDO', 'PAGO']).default('TODOS'),
    de: dataIso.optional(),
    ate: dataIso.optional(),
  })
  .refine((f) => !f.de || !f.ate || f.de <= f.ate, { message: 'Data final antes da inicial', path: ['ate'] });
export type FiltroAgrupado = z.infer<typeof agrupadoSchema>;
