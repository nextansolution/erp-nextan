import { z } from 'zod';
import { parcial } from '../common/zod.pipe';

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD');
export const decimal = (casas: number) =>
  z
    .union([z.number(), z.string()])
    .transform((v) => (typeof v === 'number' ? v : Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v)))
    .refine((v) => Number.isFinite(v) && v >= 0, 'Valor inválido')
    .transform((v) => v.toFixed(casas));

export const itemContratoSchema = z.object({
  itemId: z.uuid().nullable().optional(),
  descricao: z.string().trim().min(1).max(200),
  quantidade: decimal(3).default('1.000'),
  valorUnitario: decimal(2),
});

const base = z.object({
  clienteId: z.uuid('Escolha o cliente'),
  descricao: z.string().trim().min(2).max(200),
  dataInicio: dataIso,
  dataFim: dataIso.nullable().optional(),
  diaVencimento: z.number().int().min(1).max(31),
  periodicidade: z.enum(['MENSAL', 'BIMESTRAL', 'TRIMESTRAL', 'SEMESTRAL', 'ANUAL']).default('MENSAL'),
  cobrarProporcional: z.boolean().default(true),
  indiceReajuste: z.enum(['NENHUM', 'IPCA', 'IGPM', 'FIXO']).default('NENHUM'),
  percentualFixo: decimal(3).nullable().optional(),
  proximoReajuste: dataIso.nullable().optional(),
  contaCobrancaId: z.uuid().nullable().optional(),
  diasParaSuspensao: z.number().int().min(1).max(365).nullable().optional(),
  /** Nota fiscal que sai junto com o boleto de cada mensalidade (NF-e e NFC-e ainda não emitem). */
  notaFiscal: z.enum(['NENHUMA', 'NFSE'], { message: 'Por enquanto só dá para emitir NFS-e junto com o boleto' }).optional(),
  observacoes: z.string().max(5000).nullable().optional(),
  itens: z.array(itemContratoSchema).min(1, 'Inclua pelo menos um item'),
});

const regras = (d: Partial<z.infer<typeof base>>, ctx: z.RefinementCtx) => {
  if (d.dataFim && d.dataInicio && d.dataFim < d.dataInicio)
    ctx.addIssue({ code: 'custom', path: ['dataFim'], message: 'Fim antes do início' });
  if (d.indiceReajuste === 'FIXO' && !d.percentualFixo)
    ctx.addIssue({ code: 'custom', path: ['percentualFixo'], message: 'Informe o percentual do reajuste fixo' });
};

export const criarContratoSchema = base.superRefine(regras);
export type CriarContrato = z.infer<typeof criarContratoSchema>;
export const alterarContratoSchema = parcial(base.omit({ clienteId: true }))
  .extend({ status: z.enum(['ATIVO', 'SUSPENSO', 'ENCERRADO']).optional() })
  .superRefine(regras);
export type AlterarContrato = z.infer<typeof alterarContratoSchema>;

export const filtroContratosSchema = z.object({
  clienteId: z.uuid().optional(),
  status: z.enum(['ATIVO', 'SUSPENSO', 'ENCERRADO']).optional(),
  busca: z.string().trim().optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(100).default(20),
});
export type FiltroContratos = z.infer<typeof filtroContratosSchema>;
