import { z } from 'zod';

const idCampo = z.string().regex(/^[a-z0-9-]{1,40}$/i, 'Campo de observação inválido');

/** Observações que a empresa cria em Configurações e que aparecem na OS e/ou no pedido. */
export const camposObservacaoSchema = z
  .array(
    z.object({
      id: idCampo,
      rotulo: z.string().trim().min(1, 'Dê um nome à observação').max(60, 'Nome com até 60 letras'),
      emOs: z.boolean().default(true),
      emPedido: z.boolean().default(false),
      imprimir: z.boolean().default(true),
    }),
  )
  .max(30, 'Até 30 observações')
  .refine((l) => new Set(l.map((c) => c.id)).size === l.length, 'Observação repetida')
  .refine((l) => new Set(l.map((c) => c.rotulo.toLowerCase())).size === l.length, 'Já existe uma observação com esse nome');

/** Respostas preenchidas na OS/pedido: { idDoCampo: texto }. Respostas vazias são descartadas. */
export const observacoesExtrasSchema = z
  .record(idCampo, z.string().trim().max(5000, 'Observação com até 5000 letras'))
  .refine((r) => Object.keys(r).length <= 50, 'Observações demais')
  .transform((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v)));
