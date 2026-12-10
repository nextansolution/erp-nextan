'use client';

import { Check, Copy, QrCode, Share2 } from 'lucide-react';
import Link from 'next/link';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { copiarTexto, NAO_COPIOU } from '@/lib/copiar';
import { Aviso } from './ui';
import { api, formatarMoeda } from '@/lib/api';
import { dividirValor } from '@/lib/pagamento';

/** Pede o Pix copia e cola (com a chave da conta) e desenha o QR code. */
export function usePix(valor: number, txid?: string) {
  const [pix, setPix] = useState<{ codigo: string; imagem: string; conta: string } | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    if (!(valor > 0)) return setPix(null);
    let vivo = true;
    const t = setTimeout(async () => {
      try {
        const r = await api('/pix/codigo', { metodo: 'POST', corpo: { valor: valor.toFixed(2), txid } });
        const imagem = await QRCode.toDataURL(r.codigo, { margin: 1, width: 360, errorCorrectionLevel: 'M' });
        if (vivo) {
          setPix({ codigo: r.codigo, imagem, conta: r.conta });
          setErro('');
        }
      } catch (e: any) {
        if (vivo) {
          setPix(null);
          setErro(e.message);
        }
      }
    }, 400);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [valor, txid]);
  return { pix, erro };
}

/** QR code de Pix com o valor, mais o "copia e cola" para mandar por WhatsApp/e-mail. */
export function QrPix({ valor, txid, rotulo = 'Pix', admin = false }: { valor: number; txid?: string; rotulo?: string; admin?: boolean }) {
  const { pix, erro } = usePix(valor, txid);
  const [copiado, setCopiado] = useState(false);
  const [falhou, setFalhou] = useState(false);
  if (!(valor > 0)) return null;
  if (erro)
    return (
      <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
        <QrCode className="mr-1 inline h-4 w-4" aria-hidden />
        Para mostrar o QR code do Pix, cadastre a chave Pix numa conta bancária.{' '}
        {admin ? (
          <Link href="/contas-bancarias" className="underline">
            Cadastrar agora
          </Link>
        ) : (
          'Peça ao administrador.'
        )}
      </p>
    );
  if (!pix) return <p className="text-xs text-slate-500">Gerando o QR code do Pix…</p>;

  async function copiar() {
    const ok = await copiarTexto(pix!.codigo);
    setFalhou(!ok);
    if (ok) {
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    }
  }
  const podeCompartilhar = typeof navigator !== 'undefined' && 'share' in navigator;

  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-start">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={pix.imagem} alt={`QR code Pix de ${formatarMoeda(valor.toFixed(2))}`} className="h-40 w-40 shrink-0" />
      <div className="min-w-0 flex-1 space-y-2 text-sm">
        <p>
          <b>
            {rotulo}: {formatarMoeda(valor.toFixed(2))}
          </b>
          <span className="block text-xs text-slate-500">Conta: {pix.conta}. O cliente aponta a câmera do app do banco ou cola o código abaixo.</span>
        </p>
        {copiado && <Aviso tipo="ok">Código Pix copiado.</Aviso>}
        {falhou && <Aviso>{NAO_COPIOU}</Aviso>}
        <p className="select-all break-all rounded bg-slate-50 p-2 font-mono text-[11px] leading-snug text-slate-600">{pix.codigo}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={copiar} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm hover:border-marca hover:text-marca">
            {copiado ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            {copiado ? 'Copiado' : 'Copiar código Pix'}
          </button>
          {podeCompartilhar && (
            <button
              type="button"
              onClick={() => navigator.share({ text: `Pix de ${formatarMoeda(valor.toFixed(2))} (copia e cola):\n${pix.codigo}` }).catch(() => undefined)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm hover:border-marca hover:text-marca"
            >
              <Share2 className="h-4 w-4" aria-hidden /> Compartilhar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Pix na folha impressa: só aparece quando o meio é Pix à vista ou com entrada no Pix
 * e já existe chave Pix cadastrada (sem chave, não imprime nada).
 */
export function PixImpresso({ meioPagamentoId, total, txid }: { meioPagamentoId?: string | null; total: number; txid: string }) {
  const [meio, setMeio] = useState<{ forma: string; dias: number[] } | null>(null);
  useEffect(() => {
    if (meioPagamentoId)
      api('/meios-pagamento')
        .then((l: any[]) => setMeio(l.find((m) => m.id === meioPagamentoId) ?? null))
        .catch(() => undefined);
  }, [meioPagamentoId]);
  const n = meio?.dias.length ?? 0;
  const valor = meio && meio.forma === 'PIX' && meio.dias[0] === 0 && total > 0 ? dividirValor(total, n)[0] : 0;
  const { pix } = usePix(valor, txid);
  if (!pix) return null;
  return (
    <section className="flex items-center gap-4 border-t py-4" style={{ breakInside: 'avoid' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={pix.imagem} alt="QR code Pix" className="h-32 w-32 shrink-0" />
      <div className="min-w-0 text-xs">
        <div className="text-xs font-semibold uppercase text-slate-500">{n > 1 ? 'Entrada no Pix' : 'Pague com Pix'}</div>
        <div className="text-base font-bold">{formatarMoeda(valor.toFixed(2))}</div>
        <div className="mt-1 text-slate-600">Aponte a câmera do app do banco ou use o Pix copia e cola:</div>
        <div className="mt-1 break-all font-mono text-[10px] leading-snug text-slate-600">{pix.codigo}</div>
      </div>
    </section>
  );
}
