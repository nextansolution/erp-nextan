import { z } from 'zod';

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD');
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora no formato HH:MM');
const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => v || null);

/** Minutos de antecedência do aviso no WhatsApp: até 7 dias. Vazio (null) = sem aviso. */
export const avisoMinutos = z.number().int().min(0).max(7 * 24 * 60).nullable().optional();

export const compromissoSchema = z
  .object({
    titulo: z.string().trim().min(2, 'Escreva o assunto do compromisso').max(200),
    data: dataIso,
    horaInicio: hora.nullable().optional(),
    horaFim: hora.nullable().optional(),
    diaInteiro: z.boolean().default(false),
    /** Vazio = quem está marcando. */
    responsavelId: z.uuid().nullable().optional(),
    pessoaId: z.uuid().nullable().optional(),
    local: textoOpcional(200),
    descricao: textoOpcional(4000),
    /** Omitido = 30 minutos antes. */
    avisoMinutos,
    origem: z.enum(['TELA', 'ASSISTENTE', 'WHATSAPP']).default('TELA'),
  })
  .superRefine((d, ctx) => {
    if (d.diaInteiro) return;
    if (!d.horaInicio) ctx.addIssue({ code: 'custom', path: ['horaInicio'], message: 'Informe a hora ou marque "Dia inteiro"' });
    else if (d.horaFim && d.horaFim <= d.horaInicio) ctx.addIssue({ code: 'custom', path: ['horaFim'], message: 'A hora de término deve ser depois do início' });
  });
export type CompromissoEntrada = z.infer<typeof compromissoSchema>;

export const remarcarSchema = z
  .object({ data: dataIso, horaInicio: hora.nullable().optional(), horaFim: hora.nullable().optional() })
  .refine((d) => !d.horaFim || !d.horaInicio || d.horaFim > d.horaInicio, { message: 'A hora de término deve ser depois do início', path: ['horaFim'] });
export type Remarcar = z.infer<typeof remarcarSchema>;

export const filtroAgendaSchema = z.object({
  de: dataIso.optional(),
  ate: dataIso.optional(),
  responsavelId: z.uuid().optional(),
  pessoaId: z.uuid().optional(),
  busca: z.string().trim().max(100).optional(),
  /** Por padrão os desmarcados não aparecem. */
  incluirCancelados: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
});
export type FiltroAgenda = z.infer<typeof filtroAgendaSchema>;
