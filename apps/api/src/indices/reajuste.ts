import { Data, inicioDoMes, somarMeses } from '../common/datas';

/**
 * Regras puras do reajuste anual (sem banco, fáceis de testar).
 *
 * Período: os 12 meses mais recentes já publicados ANTES do mês do aniversário.
 * Ex.: aniversário em 01/01/2027 usa dez/2025 a nov/2026 se dezembro ainda não saiu.
 * Aceita no máximo 3 meses de atraso na publicação; se faltar, o reajuste espera.
 */
export function escolherPeriodo(dataBase: Data, mesesPublicados: Set<Data>): { inicio: Data; fim: Data } | null {
  const mesBase = inicioDoMes(dataBase);
  for (let atraso = 1; atraso <= 3; atraso++) {
    const fim = somarMeses(mesBase, -atraso);
    const inicio = somarMeses(fim, -11);
    const meses = Array.from({ length: 12 }, (_, i) => somarMeses(inicio, i));
    if (meses.every((m) => mesesPublicados.has(m))) return { inicio, fim };
  }
  return null;
}

/** Acumula variações mensais (%) em uma variação no período (%), 4 casas. */
export function acumular(percentuais: (string | number)[]): string {
  const fator = percentuais.reduce<number>((f, p) => f * (1 + Number(p) / 100), 1);
  return ((fator - 1) * 100).toFixed(4);
}

/**
 * Percentual efetivamente aplicado. Índice negativo (deflação, comum no IGP-M)
 * não reduz o preço: aplica 0%.
 */
export const percentualAplicavel = (p: string) => (Number(p) < 0 ? '0.0000' : Number(p).toFixed(4));

/** Novo valor unitário com o reajuste, arredondado em centavos. */
export function reajustar(valor: string, percentual: string): string {
  const centavos = Math.round(Number(valor) * 100 * (1 + Number(percentual) / 100) + Number.EPSILON * 100);
  return (centavos / 100).toFixed(2);
}
