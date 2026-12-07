import { z } from 'zod';
import { parcial } from '../common/zod.pipe';
import { cnpjValido, cpfValido, somenteDigitos } from '../common/documento';

const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
const digitos = (max: number) =>
  z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v ? somenteDigitos(v) : null))
    .refine((v) => !v || v.length <= max, `Máximo de ${max} dígitos`);

const base = z.object({
  tipoPessoa: z.enum(['PF', 'PJ']),
  /** Vazio vira null: pessoa física pode ser cadastrada sem CPF. */
  documento: z
    .string()
    .nullable()
    .optional()
    .transform((v) => (v ? somenteDigitos(v) || null : null)),
  nome: z.string().trim().min(2, 'Informe o nome').max(200),
  nomeFantasia: opcional(200),
  ehCliente: z.boolean().default(true),
  ehFornecedor: z.boolean().default(false),
  ehVendedor: z.boolean().default(false),
  ehTecnico: z.boolean().default(false),
  email: z.email('E-mail inválido').optional().nullable(),
  /** Um ou mais e-mails que recebem os boletos, separados por ";" ou ",". */
  emailCobranca: opcional(200).refine(
    (v) => !v || v.split(/[;,]/).every((e) => !e.trim() || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e.trim())),
    'E-mail de cobrança inválido (separe vários com ;)',
  ),
  telefone: digitos(13),
  whatsapp: digitos(13),
  whatsappOptin: z.boolean().optional(),
  whatsappOptinOrigem: opcional(100),
  inscricaoEstadual: opcional(20),
  inscricaoMunicipal: opcional(20),
  cep: digitos(8),
  logradouro: opcional(200),
  numero: opcional(20),
  complemento: opcional(100),
  bairro: opcional(100),
  cidade: opcional(100),
  uf: z
    .string()
    .length(2)
    .transform((v) => v.toUpperCase())
    .optional()
    .nullable(),
  codigoIbge: digitos(7),
  situacao: z.enum(['ATIVO', 'INATIVO', 'INADIMPLENTE']).optional(),
  /** Banco preferido para cobrar este cliente. */
  contaCobrancaId: z.uuid().nullable().optional(),
  observacoes: opcional(5000),
});

const validarDocumento = (d: { tipoPessoa?: 'PF' | 'PJ'; documento?: string | null }, ctx: z.RefinementCtx) => {
  if (d.tipoPessoa === undefined) return;
  if (!d.documento) {
    if (d.tipoPessoa === 'PJ') ctx.addIssue({ code: 'custom', path: ['documento'], message: 'Informe o CNPJ' });
    return;
  }
  const ok = d.tipoPessoa === 'PF' ? cpfValido(d.documento) : cnpjValido(d.documento);
  if (!ok) ctx.addIssue({ code: 'custom', path: ['documento'], message: d.tipoPessoa === 'PF' ? 'CPF inválido' : 'CNPJ inválido' });
};
type Papeis = { ehCliente?: boolean; ehFornecedor?: boolean; ehVendedor?: boolean; ehTecnico?: boolean };
const exigirPapel = (d: Papeis, ctx: z.RefinementCtx) => {
  if (d.ehCliente === false && d.ehFornecedor === false && d.ehVendedor === false && d.ehTecnico === false)
    ctx.addIssue({ code: 'custom', path: ['ehCliente'], message: 'Marque pelo menos um: cliente, fornecedor, vendedor ou técnico' });
};

export const criarPessoaSchema = base.superRefine(validarDocumento).superRefine(exigirPapel);
export type CriarPessoa = z.infer<typeof criarPessoaSchema>;

export const alterarPessoaSchema = parcial(base)
  .superRefine((d, ctx) => {
    if (d.tipoPessoa === undefined && d.documento)
      ctx.addIssue({ code: 'custom', path: ['documento'], message: 'Envie tipoPessoa e documento juntos' });
    validarDocumento(d, ctx);
    exigirPapel(d, ctx);
  });
export type AlterarPessoa = z.infer<typeof alterarPessoaSchema>;

export const filtroPessoasSchema = z.object({
  papel: z.enum(['cliente', 'fornecedor', 'vendedor', 'tecnico']).optional(),
  busca: z.string().trim().optional(),
  situacao: z.enum(['ATIVO', 'INATIVO', 'INADIMPLENTE']).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(100).default(20),
});
export type FiltroPessoas = z.infer<typeof filtroPessoasSchema>;
