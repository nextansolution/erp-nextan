/**
 * Mensagem de nota recusada: de qual documento é (OS, pedido, contrato, conta ou avulsa, com o cliente)
 * e de onde veio o erro. O texto do erro já começa pela origem: "Recusada pelo governo (Sefin Nacional)"
 * (o governo leu e recusou) ou "Barrada pelo ERP" (nem chegou ao governo).
 */
export function mensagemNota(n: { documento?: string | null; erro?: string | null }): string {
  const erro = n.erro ?? 'Recusada pelo governo (Sefin Nacional), sem detalhes';
  return `${n.documento ? `${n.documento} · ` : ''}${erro}${/Como resolver/.test(erro) ? '' : '. Ajuste e emita de novo em Fiscal › NFS-e.'}`;
}
