/** Situação de um e-mail enviado em palavras simples, com a cor do selo (tela E-mails enviados e OS). */
export const quandoEmail = (d: string) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function situacaoEmail(m: any): { texto: string; cor: 'verde' | 'vermelho' | 'cinza' | 'azul'; detalhe?: string } {
  if (m.status === 'DEVOLVIDA') return { texto: 'Voltou', cor: 'vermelho', detalhe: m.erro };
  if (m.status === 'ERRO') return { texto: 'Não saiu', cor: 'vermelho', detalhe: m.erro };
  if (m.status === 'SEM_DESTINATARIO') return { texto: 'Cliente sem e-mail', cor: 'cinza' };
  if (m.status === 'PENDENTE') return { texto: 'Enviando', cor: 'cinza' };
  if (m.leituraConfirmadaEm) return { texto: 'Leitura confirmada', cor: 'verde', detalhe: `Confirmou em ${quandoEmail(m.leituraConfirmadaEm)}` };
  if (m.abertaEm) return { texto: 'Aberto', cor: 'verde', detalhe: `Aberto em ${quandoEmail(m.abertaEm)}${m.aberturas > 1 ? ` (${m.aberturas} vezes)` : ''}` };
  return { texto: 'Enviado', cor: 'azul', detalhe: m.rastreado ? 'Ainda não abriu (ou o programa dele bloqueia imagens)' : undefined };
}
