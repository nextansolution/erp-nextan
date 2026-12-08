import { z } from 'zod';

/**
 * Pix "copia e cola" estático (BR Code, padrão EMV do Banco Central). Não passa pelo banco:
 * usa a chave Pix da empresa e o valor. O pagamento cai na conta, mas o ERP não fica sabendo
 * sozinho; a baixa automática só vem com o Pix do banco (Cora/C6) ligado.
 */

/** Tira acentos e caracteres que o padrão não aceita, e corta no tamanho máximo. */
const limpar = (t: string, max: number) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 .,\-\/]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

const campo = (id: string, valor: string) => `${id}${String(valor.length).padStart(2, '0')}${valor}`;

/** CRC16-CCITT (polinômio 0x1021, início 0xFFFF), exigido no fim do código. */
export function crc16(texto: string) {
  let crc = 0xffff;
  for (const b of Buffer.from(texto, 'utf8')) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function codigoPix(d: { chave: string; nome: string; cidade: string; valor?: number | null; txid?: string | null; descricao?: string | null }) {
  const conta = campo('00', 'br.gov.bcb.pix') + campo('01', d.chave) + (d.descricao ? campo('02', limpar(d.descricao, 40)) : '');
  const txid = (d.txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const corpo =
    campo('00', '01') +
    campo('26', conta) +
    campo('52', '0000') +
    campo('53', '986') +
    (d.valor && d.valor > 0 ? campo('54', d.valor.toFixed(2)) : '') +
    campo('58', 'BR') +
    campo('59', limpar(d.nome, 25) || 'RECEBEDOR') +
    campo('60', limpar(d.cidade, 15) || 'BRASIL') +
    campo('62', campo('05', txid)) +
    '6304';
  return corpo + crc16(corpo);
}

/**
 * Chave Pix: CPF, CNPJ, e-mail, celular (+55...) ou chave aleatória.
 * Aceita CPF/CNPJ/celular com pontuação e devolve no formato do Banco Central.
 */
export const chavePixSchema = z
  .string()
  .trim()
  .max(77)
  .transform((v, ctx) => {
    const so = v.replace(/\D/g, '');
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) return v.toLowerCase();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return v.toLowerCase();
    if (/^\+?55\d{10,11}$/.test(v.replace(/[\s()\-]/g, '')) && v.trim().startsWith('+')) return `+${so}`;
    if (/^[\d.\-\/\s]+$/.test(v) && (so.length === 11 || so.length === 14)) return so;
    if (/^[\d()\-\s]+$/.test(v) && (so.length === 10 || so.length === 11)) return `+55${so}`;
    ctx.addIssue({ code: 'custom', message: 'Chave Pix inválida: use CPF, CNPJ, e-mail, celular com DDD ou a chave aleatória' });
    return z.NEVER;
  });
