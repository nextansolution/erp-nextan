import { acumular, escolherPeriodo, percentualAplicavel, reajustar } from './reajuste';

const meses = (de: string, n: number) => {
  const r = new Set<string>();
  let [a, m] = de.split('-').map(Number);
  for (let i = 0; i < n; i++) {
    r.add(`${a}-${String(m).padStart(2, '0')}-01`);
    if (++m > 12) (m = 1), a++;
  }
  return r;
};

describe('reajuste', () => {
  it('usa os 12 meses anteriores ao aniversário quando já publicados', () => {
    expect(escolherPeriodo('2027-01-01', meses('2026-01-01', 12))).toEqual({ inicio: '2026-01-01', fim: '2026-12-01' });
  });

  it('volta um mês se o último ainda não saiu', () => {
    expect(escolherPeriodo('2027-01-15', meses('2025-12-01', 12))).toEqual({ inicio: '2025-12-01', fim: '2026-11-01' });
  });

  it('espera se faltar mês no meio ou atraso grande', () => {
    const s = meses('2025-12-01', 12);
    s.delete('2026-05-01');
    expect(escolherPeriodo('2027-01-01', s)).toBeNull();
    expect(escolherPeriodo('2027-06-01', meses('2025-01-01', 12))).toBeNull();
  });

  it('acumula de forma composta', () => {
    expect(acumular(Array(12).fill('1'))).toBe('12.6825');
    expect(acumular(['0.50', '-0.20'])).toBe('0.2990');
  });

  it('não reduz preço com índice negativo', () => {
    expect(percentualAplicavel('-1.2345')).toBe('0.0000');
    expect(percentualAplicavel('4.5')).toBe('4.5000');
  });

  it('arredonda o novo valor em centavos', () => {
    expect(reajustar('300.00', '4.8700')).toBe('314.61');
    expect(reajustar('99.99', '3.3333')).toBe('103.32');
  });
});
