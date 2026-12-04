import { z } from 'zod';
import { cnpjValido, somenteDigitos } from '../common/documento';

export const senhaSchema = z.string().min(8, 'A senha precisa ter pelo menos 8 caracteres').max(100);

export const cadastroEmpresaSchema = z.object({
  empresa: z.object({
    razaoSocial: z.string().trim().min(2).max(200),
    nomeFantasia: z.string().trim().max(200).optional(),
    cnpj: z.string().transform(somenteDigitos).refine(cnpjValido, 'CNPJ inválido'),
  }),
  admin: z.object({
    nome: z.string().trim().min(2).max(150),
    email: z.email('E-mail inválido'),
    senha: senhaSchema,
  }),
});
export type CadastroEmpresa = z.infer<typeof cadastroEmpresaSchema>;

export const loginSchema = z.object({ email: z.email('E-mail inválido'), senha: z.string().min(1) });
export type Login = z.infer<typeof loginSchema>;
