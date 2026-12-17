/**
 * Conversão dos valores como chegam de outros sistemas ("1.587,83", "189.900000",
 * "20/02/2026", "2026-02-20", "0000-00-00", "Sim", "Ativo"...) para o formato do ERP.
 */

/** Minúsculas, sem acento, sem pontuação e espaços repetidos: para comparar títulos e nomes. */
export function chave(v: string | null | undefined): string {
  return String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const digitos = (v: string | null | undefined) => String(v ?? '').replace(/\D/g, '');

/** Texto limpo ou null; corta no tamanho do campo. */
export function texto(v: string | null | undefined, max: number): string | null {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
}

/**
 * Número em texto, nos formatos brasileiro e americano. Decide pelo último separador:
 * "1.587,83" e "1587,83" → 1587.83; "1,587.83", "189.900000" e "1.0000" → número com ponto decimal.
 * Um ponto só é decimal ("1.5"); vários pontos são de milhar ("1.234.567").
 */
export function numero(v: string | null | undefined): number | null {
  let t = String(v ?? '').replace(/R\$|\s/g, '').trim();
  if (!t) return null;
  let negativo = false;
  if (/^\(.*\)$/.test(t)) {
    negativo = true;
    t = t.slice(1, -1);
  }
  if (t.startsWith('-')) {
    negativo = true;
    t = t.slice(1);
  }
  const v1 = t.lastIndexOf(',');
  const p1 = t.lastIndexOf('.');
  if (v1 >= 0 && p1 >= 0) t = v1 > p1 ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (v1 >= 0) t = (t.match(/,/g)!.length > 1 ? t.replace(/,/g, '') : t.replace(',', '.'));
  else if (p1 >= 0 && t.match(/\./g)!.length > 1) t = t.replace(/\./g, '');
  if (!/^\d*\.?\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? (negativo ? -n : n) : null;
}

export const dinheiro = (n: number) => (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);

const valida = (a: number, m: number, d: number) => {
  if (a < 1900 || a > 2200 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(a, m, 0)).getUTCDate();
};
const iso = (a: number, m: number, d: number) => `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/**
 * Data em AAAA-MM-DD. Aceita dd/mm/aaaa, dd/mm/aa, aaaa-mm-dd (com hora ou não) e o número
 * de série do Excel. Vazio e "0000-00-00" → null. Texto que não é data → undefined.
 */
export function data(v: string | null | undefined): string | null | undefined {
  const t = String(v ?? '').trim();
  if (!t || /^0{2,4}[-/.]0{1,2}[-/.]0{1,4}/.test(t)) return null;
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return valida(+m[1], +m[2], +m[3]) ? iso(+m[1], +m[2], +m[3]) : undefined;
  m = t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/);
  if (m) {
    const a = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return valida(a, +m[2], +m[1]) ? iso(a, +m[2], +m[1]) : undefined;
  }
  if (/^\d{5}(\.\d+)?$/.test(t)) {
    const d = new Date(Math.round((Number(t) - 25569) * 86400 * 1000));
    return d.toISOString().slice(0, 10);
  }
  return undefined;
}

/** "Sim", "S", "1", "true", "X", "Ativo" → true; "Não", "N", "0", "false", "Inativo" → false. */
export function simNao(v: string | null | undefined): boolean | null {
  const t = chave(v);
  if (!t) return null;
  if (['sim', 's', '1', 'true', 'x', 'yes', 'y', 'ativo', 'ativa', 'a'].includes(t)) return true;
  if (['nao', 'n', '0', 'false', 'no', 'inativo', 'inativa', 'i', 'bloqueado', 'excluido'].includes(t)) return false;
  return null;
}

export function uf(v: string | null | undefined): string | null {
  const t = String(v ?? '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(t) ? t : null;
}

/** Junta partes que existem com o separador. */
export const juntar = (partes: (string | null | undefined | false)[], sep = ' · ') => partes.filter(Boolean).join(sep) || null;

/** Palavras que indicam empresa no nome (para criar cadastro sem CNPJ como PJ). */
export const PARECE_EMPRESA = /\b(ltda|me|epp|eireli|s a|sa|s s|ss|mei|cia|comercio|industria|servicos|associacao|condominio|igreja|prefeitura|secretaria|banco|detran|receita|governo|instituto|clinica|escola|transportes?)\b/;
