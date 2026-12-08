import { BadRequestException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { somarDias, somarMeses } from '../common/datas';
import type { Tx } from '../db/db.service';
import { meiosPagamento } from '../db/schema';

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD');

export const FORMAS_PAGAMENTO = ['PIX', 'BOLETO', 'CARTAO_CREDITO', 'CARTAO_DEBITO', 'DINHEIRO', 'TRANSFERENCIA', 'OUTRO'] as const;

/** Prazos em dias, sem repetir, do menor para o maior. */
const diasSchema = z
  .array(z.number().int('Dias inteiros').min(0, 'Prazo não pode ser negativo').max(3650, 'Prazo de até 10 anos'))
  .min(1, 'Informe pelo menos uma parcela')
  .max(60, 'Até 60 parcelas')
  .transform((l) => [...l].sort((a, b) => a - b))
  .refine((l) => new Set(l).size === l.length, 'Prazo repetido: cada parcela precisa de um dia diferente');

const baseMeio = z.object({
  nome: z.string().trim().min(2, 'Dê um nome, ex.: 7/14/21 no boleto').max(100),
  forma: z.enum(FORMAS_PAGAMENTO),
  dias: diasSchema,
  ativo: z.boolean().optional(),
});
export const criarMeioSchema = baseMeio;
export const alterarMeioSchema = baseMeio.partial();
export type CriarMeio = z.infer<typeof criarMeioSchema>;
export type AlterarMeio = z.infer<typeof alterarMeioSchema>;

/** Campos de pagamento que a OS e o pedido têm em comum. */
export const camposPagamento = {
  meioPagamentoId: z.uuid().nullable().optional(),
  /** Datas escolhidas no calendário quando nenhum meio serve. */
  vencimentos: z
    .array(dataIso)
    .min(1, 'Escolha pelo menos uma data')
    .max(60, 'Até 60 parcelas')
    .transform((l) => [...l].sort())
    .nullable()
    .optional(),
};

/** Confere se o meio de pagamento é da empresa (a RLS já filtra) e está ativo. */
export async function validarMeio(tx: Tx, meioPagamentoId: string | null | undefined) {
  if (!meioPagamentoId) return null;
  const [m] = await tx.select().from(meiosPagamento).where(eq(meiosPagamento.id, meioPagamentoId));
  if (!m) throw new BadRequestException('Meio de pagamento não encontrado');
  if (!m.ativo) throw new BadRequestException('Meio de pagamento inativo');
  return m;
}

/** Datas de vencimento de um meio, contando os dias a partir da data base. */
export const datasDoMeio = (dias: number[], base: string) => dias.map((d) => somarDias(base, d));

/**
 * Datas das parcelas no faturamento: as escolhidas (vencimentos) ou o jeito antigo
 * (1º vencimento + N parcelas mensais).
 */
export function datasFaturamento(d: { vencimento?: string; parcelas: number; vencimentos?: string[] }) {
  if (d.vencimentos?.length) return d.vencimentos;
  return Array.from({ length: d.parcelas }, (_, i) => somarMeses(d.vencimento!, i));
}
