/** Meio de pagamento configurado pela empresa (Configurações > Financeiro). */
export type MeioPagamento = { id: string; nome: string; forma: string; dias: number[]; ativo: boolean };

export const FORMAS: Record<string, string> = {
  PIX: 'Pix',
  BOLETO: 'Boleto',
  CARTAO_CREDITO: 'Cartão de crédito',
  CARTAO_DEBITO: 'Cartão de débito',
  DINHEIRO: 'Dinheiro',
  TRANSFERENCIA: 'Transferência',
  OUTRO: 'Outro',
};

/** Sugestões para a empresa começar (ela pode mudar tudo). */
export const SUGESTOES_MEIOS: Omit<MeioPagamento, 'id' | 'ativo'>[] = [
  { nome: 'À vista no Pix', forma: 'PIX', dias: [0] },
  { nome: '7 dias no boleto', forma: 'BOLETO', dias: [7] },
  { nome: '21 dias no boleto', forma: 'BOLETO', dias: [21] },
  { nome: '7/14/21 no boleto', forma: 'BOLETO', dias: [7, 14, 21] },
  { nome: '30/60/90 no boleto', forma: 'BOLETO', dias: [30, 60, 90] },
  { nome: 'Entrada + 30 dias', forma: 'BOLETO', dias: [0, 30] },
  { nome: 'Cartão de crédito em 3x', forma: 'CARTAO_CREDITO', dias: [30, 60, 90] },
];

export const hojeIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

export function somarDias(base: string, dias: number) {
  const [a, m, d] = base.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

export const datasDoMeio = (dias: number[], base = hojeIso()) => dias.map((d) => somarDias(base, d));

export const dataCurta = (d: string) => new Date(d + 'T12:00').toLocaleDateString('pt-BR');

/** "7/14/21" -> [7, 14, 21] (aceita barra, vírgula, espaço ou ponto e vírgula). */
export const lerDias = (t: string) =>
  t
    .split(/[\/,;\s]+/)
    .filter(Boolean)
    .map(Number);

/** Divide o total em centavos; a diferença fica na 1ª parcela (igual ao Financeiro). */
export function dividirValor(total: number, n: number) {
  if (n < 1) return [];
  const c = Math.round(total * 100);
  const base = Math.floor(c / n);
  return Array.from({ length: n }, (_, i) => (base + (i === 0 ? c - base * n : 0)) / 100);
}

/** Como o prazo aparece para as pessoas: "à vista", "7 dias", "7/14/21 dias". */
export const descreverDias = (dias: number[]) => (dias.length === 1 && dias[0] === 0 ? 'no dia' : `${dias.join('/')} dia${dias.length === 1 && dias[0] === 1 ? '' : 's'}`);
