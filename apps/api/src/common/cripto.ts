import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Cifra credenciais de bancos (AES-256-GCM). A chave vem de CHAVE_CRIPTOGRAFIA
 * (qualquer texto longo; é derivado com SHA-256). Sem ela em produção, a API não sobe.
 */
const segredo = process.env.CHAVE_CRIPTOGRAFIA ?? 'chave-de-desenvolvimento-nao-usar-em-producao';
if (process.env.NODE_ENV === 'production' && !process.env.CHAVE_CRIPTOGRAFIA) {
  throw new Error('Defina CHAVE_CRIPTOGRAFIA em produção.');
}
const chave = createHash('sha256').update(segredo).digest();

export function cifrar(dados: unknown): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', chave, iv);
  const corpo = Buffer.concat([c.update(JSON.stringify(dados), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), corpo].map((b) => b.toString('base64')).join('.');
}

export function decifrar<T = Record<string, string>>(texto: string): T {
  const [iv, tag, corpo] = texto.split('.').map((p) => Buffer.from(p, 'base64'));
  const d = createDecipheriv('aes-256-gcm', chave, iv);
  d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(corpo), d.final()]).toString('utf8'));
}
