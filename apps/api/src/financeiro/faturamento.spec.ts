import { calcularParcela } from './faturamento';

const base = { dataInicio: '2026-01-01', dataFim: null, diaVencimento: 10, periodicidade: 'MENSAL' as const, cobrarProporcional: true };

describe('calcularParcela', () => {
  it('cobra o valor cheio todo mês', () => {
    expect(calcularParcela(base, '300.00', '2026-03-15')).toEqual({ competencia: '2026-03-01', valor: '300.00', vencimento: '2026-03-10', proporcional: false });
  });

  it('não cobra antes do início nem depois do fim', () => {
    expect(calcularParcela(base, '300', '2025-12-01')).toBeNull();
    expect(calcularParcela({ ...base, dataFim: '2026-06-20' }, '300', '2026-07-01')).toBeNull();
    expect(calcularParcela({ ...base, dataFim: '2026-06-20' }, '300', '2026-06-01')).not.toBeNull();
  });

  it('cobra proporcional no primeiro mês', () => {
    // Começou dia 21 de abril (30 dias): 10 dias de 30.
    const p = calcularParcela({ ...base, dataInicio: '2026-04-21' }, '300.00', '2026-04-01');
    expect(p?.valor).toBe('100.00');
    expect(p?.proporcional).toBe(true);
    // Vencimento dia 10 seria antes do início: vai para maio.
    expect(p?.vencimento).toBe('2026-05-10');
  });

  it('respeita a opção de não cobrar proporcional', () => {
    expect(calcularParcela({ ...base, dataInicio: '2026-04-21', cobrarProporcional: false }, '300', '2026-04-01')?.valor).toBe('300.00');
  });

  it('usa o último dia quando o mês não tem o dia de vencimento', () => {
    expect(calcularParcela({ ...base, diaVencimento: 31 }, '100', '2026-02-01')?.vencimento).toBe('2026-02-28');
    expect(calcularParcela({ ...base, diaVencimento: 31 }, '100', '2028-02-01')?.vencimento).toBe('2028-02-29');
  });

  it('cobra trimestral e anual só nos meses certos', () => {
    const tri = { ...base, periodicidade: 'TRIMESTRAL' as const };
    expect(calcularParcela(tri, '900', '2026-01-01')).not.toBeNull();
    expect(calcularParcela(tri, '900', '2026-02-01')).toBeNull();
    expect(calcularParcela(tri, '900', '2026-04-01')).not.toBeNull();
    const anual = { ...base, periodicidade: 'ANUAL' as const };
    expect(calcularParcela(anual, '1200', '2026-12-01')).toBeNull();
    expect(calcularParcela(anual, '1200', '2027-01-01')).not.toBeNull();
  });

  it('arredonda centavos corretamente', () => {
    // 3 dias de 31 em janeiro sobre 99,99 = 9,6764... → 9,68
    expect(calcularParcela({ ...base, dataInicio: '2026-01-29' }, '99.99', '2026-01-01')?.valor).toBe('9.68');
  });
});
