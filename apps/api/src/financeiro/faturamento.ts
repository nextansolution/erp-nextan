import { contratos } from '../db/schema';
import { Data, dia, dinheiro, inicioDoMes, mesesEntre, montar, somarMeses, ultimoDiaDoMes, anoMes } from '../common/datas';

const INTERVALO = { MENSAL: 1, BIMESTRAL: 2, TRIMESTRAL: 3, SEMESTRAL: 6, ANUAL: 12 } as const;

export interface ParcelaCalculada {
  competencia: Data;
  valor: string;
  vencimento: Data;
  proporcional: boolean;
}

/**
 * Regra pura (sem banco) de quanto e quando cobrar um contrato numa competência.
 * Devolve null quando o contrato não cobra naquele mês.
 */
export function calcularParcela(
  c: Pick<typeof contratos.$inferSelect, 'dataInicio' | 'dataFim' | 'diaVencimento' | 'periodicidade' | 'cobrarProporcional'>,
  valorCheio: string | number,
  competencia: Data,
): ParcelaCalculada | null {
  const comp = inicioDoMes(competencia);
  const inicioMes = inicioDoMes(c.dataInicio);
  if (comp < inicioMes) return null;
  if (c.dataFim && comp > inicioDoMes(c.dataFim)) return null;
  const meses = mesesEntre(inicioMes, comp);
  if (meses % INTERVALO[c.periodicidade] !== 0) return null;

  const [ano, mes] = anoMes(comp);
  let valor = Number(valorCheio);
  let proporcional = false;
  if (meses === 0 && c.cobrarProporcional && c.periodicidade === 'MENSAL' && dia(c.dataInicio) > 1) {
    const diasMes = ultimoDiaDoMes(ano, mes);
    valor = (valor * (diasMes - dia(c.dataInicio) + 1)) / diasMes;
    proporcional = true;
  }
  if (valor <= 0) return null;

  let vencimento = montar(ano, mes, c.diaVencimento);
  // Vencimento antes de o contrato começar: joga para o mês seguinte.
  if (vencimento < c.dataInicio) {
    const [a2, m2] = anoMes(somarMeses(comp, 1));
    vencimento = montar(a2, m2, c.diaVencimento);
  }
  return { competencia: comp, valor: dinheiro(valor), vencimento, proporcional };
}
