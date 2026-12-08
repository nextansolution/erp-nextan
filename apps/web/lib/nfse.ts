import { lerSessao } from './api';

/**
 * Mensagem de nota recusada: de qual documento é (OS, pedido, contrato, conta ou avulsa, com o cliente)
 * e de onde veio o erro. O texto do erro já começa pela origem: "Recusada pelo governo (Sefin Nacional)"
 * (o governo leu e recusou) ou "Barrada pelo ERP" (nem chegou ao governo).
 */
export function mensagemNota(n: { documento?: string | null; erro?: string | null }): string {
  const erro = n.erro ?? 'Recusada pelo governo (Sefin Nacional), sem detalhes';
  return `${n.documento ? `${n.documento} · ` : ''}${erro}${/Como resolver/.test(erro) ? '' : '. Ajuste e emita de novo em Fiscal › NFS-e.'}`;
}

/** Baixa o XML da NFS-e autorizada (para guardar ou mandar ao contador). */
export async function baixarXmlNota(n: { id: string; numero?: string | null; numeroDps?: number; chaveAcesso?: string | null }) {
  const s = lerSessao();
  const r = await fetch(`/api/nfse/notas/${n.id}/xml`, { headers: s ? { Authorization: `Bearer ${s.token}` } : {} });
  if (!r.ok) throw new Error('Esta nota ainda não tem o XML do governo.');
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `NFSe-${n.numero ?? n.numeroDps}-${n.chaveAcesso ?? ''}.xml`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Lista de notas emitidas com a nota destacada (e, se pedido, já com o cancelamento aberto). */
export const urlNotaNaLista = (n: { id: string; status: string; numero?: string | null }, cancelar = false) =>
  `/fiscal/nfse?${new URLSearchParams({ salvo: n.id, status: n.status, numero: String(n.numero ?? ''), ...(cancelar ? { cancelar: '1' } : {}) })}`;

/** Texto do resultado de um envio por e-mail (mensagem gravada pela API). */
export function resultadoEmail(m: { status: string; para?: string | null; erro?: string | null }, oQue: string): { tipo: 'ok' | 'erro'; texto: string } {
  if (m.status === 'SEM_DESTINATARIO') return { tipo: 'erro', texto: 'O cliente não tem e-mail cadastrado. Coloque o e-mail no cadastro dele e envie de novo.' };
  if (m.status === 'ERRO') return { tipo: 'erro', texto: `O servidor de e-mail recusou: ${m.erro}` };
  return { tipo: 'ok', texto: `${oQue} enviado para ${m.para}.` };
}
