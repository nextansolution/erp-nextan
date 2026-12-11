import { Tx } from '../db/db.service';
import { empresaLogos } from '../db/schema';

/** Tamanho máximo da logo (o PDF e o e-mail carregam a imagem inteira). */
export const MAX_LOGO = 1024 * 1024;

/** Só PNG e JPEG: são os formatos que o PDF e todos os programas de e-mail mostram. Reconhece pelos primeiros bytes. */
export function tipoLogo(b: Buffer): 'image/png' | 'image/jpeg' | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

export type Logo = { conteudo: Buffer; tipo: string };

/** Logo da empresa do contexto (`comEmpresa`), ou null se ela ainda não enviou. */
export async function logoDaEmpresa(tx: Tx): Promise<Logo | null> {
  const [l] = await tx.select().from(empresaLogos);
  return l ? { conteudo: l.conteudo, tipo: l.tipoConteudo } : null;
}

/** Identificador da logo dentro do e-mail (imagem embutida, não anexo solto). */
export const CID_LOGO = 'logo-empresa@erp';

/** Anexo embutido da logo, para os e-mails que mostram `<img src="cid:...">`. */
export const anexoLogo = (l: Logo) => ({ nome: l.tipo === 'image/png' ? 'logo.png' : 'logo.jpg', conteudo: l.conteudo, tipo: l.tipo, cid: CID_LOGO });
