/**
 * Números de celular do Brasil no WhatsApp.
 *
 * A Meta às vezes manda o número sem o 9 da frente (5547 8888-7777 em vez de
 * 5547 9 8888-7777). Para achar a pessoa, comparamos só o DDD e os 8 últimos dígitos.
 */
export function soDigitos(n: string | null | undefined): string {
  return (n ?? '').replace(/\D/g, '');
}

/** Número completo com 55 (para enviar pela Cloud API). */
export function numeroInternacional(n: string | null | undefined): string {
  const d = soDigitos(n);
  if (!d) return '';
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d;
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d;
}

/** Chave para comparar: DDD + 8 últimos dígitos. Vazio quando o número não parece brasileiro. */
export function chaveCelular(n: string | null | undefined): string {
  const d = numeroInternacional(n);
  if (!d.startsWith('55') || d.length < 12) return d;
  return d.slice(2, 4) + d.slice(-8);
}

export const mesmoCelular = (a: string | null | undefined, b: string | null | undefined) => {
  const ka = chaveCelular(a);
  return !!ka && ka === chaveCelular(b);
};
