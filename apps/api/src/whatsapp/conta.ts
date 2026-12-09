import { and, eq } from 'drizzle-orm';
import { decifrar } from '../common/cripto';
import type { Tx } from '../db/db.service';
import { contasWhatsapp } from '../db/schema';
import type { AcessoWhatsapp } from './cloud-api';

export type ContaWhatsapp = typeof contasWhatsapp.$inferSelect;
export type Credenciais = { token?: string; appSecret?: string };

export const credenciais = (c: ContaWhatsapp): Credenciais => (c.credenciaisCifradas ? decifrar<Credenciais>(c.credenciaisCifradas) : {});

/** Número da empresa ligado (dentro de comEmpresa). */
export async function contaAtiva(tx: Tx): Promise<ContaWhatsapp | null> {
  const [c] = await tx.select().from(contasWhatsapp).where(and(eq(contasWhatsapp.ativo, true)));
  return c ?? null;
}

export function acesso(c: ContaWhatsapp): AcessoWhatsapp {
  const cred = credenciais(c);
  if (!cred.token) throw new Error('Falta o token de acesso do WhatsApp em Integrações > WhatsApp');
  return { phoneNumberId: c.phoneNumberId, token: cred.token };
}
