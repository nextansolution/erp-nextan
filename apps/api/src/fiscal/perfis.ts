import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { parcial } from '../common/zod.pipe';
import type { Tx } from '../db/db.service';
import { empresas, perfisFiscais } from '../db/schema';
import { CSOSN, CST_ICMS, CST_IPI, CST_PIS_COFINS, ehSimples, ORIGENS, perfisSugeridos } from './tabelas';

const codigoDe = (lista: { codigo: string }[], msg: string) =>
  z
    .string()
    .trim()
    .refine((v) => lista.some((o) => o.codigo === v), msg);
const vazioNulo = <T extends z.ZodTypeAny>(s: T) => z.union([s, z.literal('').transform(() => null), z.null()]).optional();
const aliquota = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === 'number' ? v : Number(String(v).replace(',', '.'))))
  .refine((v) => Number.isFinite(v) && v >= 0 && v <= 100, 'Alíquota entre 0 e 100')
  .transform(String);
const cfop = z.string().trim().regex(/^[1-7]\d{3}$/, 'CFOP tem 4 dígitos');

const base = z.object({
  nome: z.string().trim().min(2, 'Dê um nome ao perfil').max(100),
  tipo: z.enum(['PRODUTO', 'SERVICO']),
  padrao: z.boolean().optional(),
  origem: codigoDe(ORIGENS, 'Origem inválida').default('0'),
  cfopEstadual: vazioNulo(cfop),
  cfopInterestadual: vazioNulo(cfop),
  icmsCst: vazioNulo(codigoDe([...CSOSN, ...CST_ICMS], 'CST/CSOSN do ICMS inválido')),
  icmsAliquota: vazioNulo(aliquota),
  pisCst: vazioNulo(codigoDe(CST_PIS_COFINS, 'CST do PIS inválido')),
  pisAliquota: vazioNulo(aliquota),
  cofinsCst: vazioNulo(codigoDe(CST_PIS_COFINS, 'CST da COFINS inválido')),
  cofinsAliquota: vazioNulo(aliquota),
  ipiCst: vazioNulo(codigoDe(CST_IPI, 'CST do IPI inválido')),
  ipiAliquota: vazioNulo(aliquota),
  ipiEnquadramento: vazioNulo(z.string().trim().regex(/^\d{3}$/, 'Enquadramento do IPI tem 3 dígitos')),
  issAliquota: vazioNulo(aliquota),
  cClassTrib: vazioNulo(z.string().trim().regex(/^\d{6}$/, 'A classificação tributária (cClassTrib) tem 6 dígitos')),
  conferido: z.boolean().optional(),
  observacoes: vazioNulo(z.string().trim().max(2000)),
  ativo: z.boolean().optional(),
});
export const criarPerfilSchema = base;
export const alterarPerfilSchema = parcial(base);
export type DadosPerfil = z.infer<typeof alterarPerfilSchema>;

/** O CST do IBS/CBS sai dos 3 primeiros dígitos da classificação. */
export function comCstIbsCbs<T extends { cClassTrib?: string | null }>(d: T) {
  return d.cClassTrib === undefined ? d : { ...d, ibsCbsCst: d.cClassTrib ? d.cClassTrib.slice(0, 3) : null };
}

/** Confere o CST do ICMS com o regime da empresa (CSOSN no Simples, CST no normal). */
export function conferirIcmsComRegime(regime: string | null | undefined, icmsCst?: string | null) {
  if (!icmsCst || !regime) return null;
  if (ehSimples(regime) && !CSOSN.some((o) => o.codigo === icmsCst)) return 'No Simples Nacional o ICMS usa o CSOSN (3 dígitos, ex.: 102).';
  if (!ehSimples(regime) && !CST_ICMS.some((o) => o.codigo === icmsCst)) return 'No Lucro Presumido/Real o ICMS usa o CST (2 dígitos, ex.: 00).';
  return null;
}

export async function regimeDa(tx: Tx) {
  const [e] = await tx.select({ regime: empresas.regimeTributario }).from(empresas);
  return e?.regime ?? null;
}

/**
 * Se a empresa já disse o regime e ainda não tem perfis, cria os sugeridos.
 * É o que deixa o produto novo com a parte fiscal preenchida sozinha.
 */
export async function garantirPerfis(tx: Tx, u: UsuarioLogado, auditoria: AuditoriaService) {
  const [algum] = await tx.select({ id: perfisFiscais.id }).from(perfisFiscais).limit(1);
  if (algum) return;
  const regime = await regimeDa(tx);
  if (!regime) return;
  for (const p of perfisSugeridos(regime)) {
    const [novo] = await tx
      .insert(perfisFiscais)
      .values({ ...p, empresaId: u.empresaId, origem: '0', cClassTrib: '000001', ibsCbsCst: '000', conferido: false })
      .returning();
    await auditoria.registrar(tx, u, 'CRIAR', 'perfil_fiscal', novo.id, null, novo);
  }
}

export async function perfilPadrao(tx: Tx, tipo: 'PRODUTO' | 'SERVICO') {
  const [p] = await tx
    .select({ id: perfisFiscais.id })
    .from(perfisFiscais)
    .where(and(eq(perfisFiscais.tipo, tipo), eq(perfisFiscais.ativo, true)))
    .orderBy(desc(perfisFiscais.padrao), asc(perfisFiscais.nome))
    .limit(1);
  return p?.id ?? null;
}

/** Só um perfil padrão por tipo. */
export function tirarPadrao(tx: Tx, tipo: 'PRODUTO' | 'SERVICO', excetoId?: string) {
  const conds = [eq(perfisFiscais.tipo, tipo), eq(perfisFiscais.padrao, true)];
  if (excetoId) conds.push(ne(perfisFiscais.id, excetoId));
  return tx.update(perfisFiscais).set({ padrao: false }).where(and(...conds));
}
