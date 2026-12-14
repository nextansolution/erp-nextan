/**
 * Datas de negócio como texto 'AAAA-MM-DD' (sem fuso), para evitar o clássico
 * "vencimento um dia antes" por causa de UTC.
 */
export type Data = string;

const p2 = (n: number) => String(n).padStart(2, '0');
const partes = (d: Data) => d.split('-').map(Number) as [number, number, number];

/** Hoje no fuso de Brasília. */
export function hoje(): Data {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

export const ultimoDiaDoMes = (ano: number, mes: number) => new Date(Date.UTC(ano, mes, 0)).getUTCDate();

export function montar(ano: number, mes: number, dia: number): Data {
  return `${ano}-${p2(mes)}-${p2(Math.min(dia, ultimoDiaDoMes(ano, mes)))}`;
}

/** Primeiro dia do mês da data. */
export const inicioDoMes = (d: Data): Data => `${d.slice(0, 7)}-01`;

export function somarMeses(d: Data, meses: number): Data {
  const [a, m, dia] = partes(d);
  const total = a * 12 + (m - 1) + meses;
  return montar(Math.floor(total / 12), (total % 12) + 1, dia);
}

export function somarDias(d: Data, dias: number): Data {
  const [a, m, dia] = partes(d);
  return new Date(Date.UTC(a, m - 1, dia + dias)).toISOString().slice(0, 10);
}

export function mesesEntre(de: Data, ate: Data): number {
  const [a1, m1] = partes(de);
  const [a2, m2] = partes(ate);
  return (a2 - a1) * 12 + (m2 - m1);
}

export function diasEntre(de: Data, ate: Data): number {
  const [a1, m1, d1] = partes(de);
  const [a2, m2, d2] = partes(ate);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 864e5);
}

export const dia = (d: Data) => partes(d)[2];
export const anoMes = (d: Data) => partes(d).slice(0, 2) as [number, number];

/** Arredonda dinheiro em 2 casas (meio para cima) e devolve texto para o Postgres. */
export const dinheiro = (v: number) => (Math.round((v + Number.EPSILON) * 100) / 100).toFixed(2);

/** Divide um total em n parcelas; os centavos que sobram vão para a primeira. */
export function dividir(total: string, n: number): string[] {
  const centavos = Math.round(Number(total) * 100);
  const base = Math.floor(centavos / n);
  return Array.from({ length: n }, (_, i) => ((base + (i === 0 ? centavos - base * n : 0)) / 100).toFixed(2));
}

const FUSO = 'America/Sao_Paulo';

/** Data e hora (HH:MM) de um instante, no fuso de Brasília. */
export function noFuso(d: Date): { data: Data; hora: string; diaSemana: number } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  const data = `${p.year}-${p.month}-${p.day}`;
  const [a, m, dd] = partes(data);
  return { data, hora: `${p.hour}:${p.minute}`, diaSemana: new Date(Date.UTC(a, m - 1, dd)).getUTCDay() };
}

/** Instante de uma data + hora (HH:MM) no fuso de Brasília (o horário de verão, se voltar, é levado em conta). */
export function instante(data: Data, hora = '00:00'): Date {
  const [a, m, d] = partes(data);
  const [h, mi] = hora.split(':').map(Number);
  const comoUtc = Date.UTC(a, m - 1, d, h, mi);
  const visto = noFuso(new Date(comoUtc));
  const [va, vm, vd] = partes(visto.data);
  const [vh, vmi] = visto.hora.split(':').map(Number);
  const desvio = Date.UTC(va, vm - 1, vd, vh, vmi) - comoUtc;
  return new Date(comoUtc - desvio);
}

export const DIAS_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
