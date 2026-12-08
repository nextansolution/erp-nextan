'use client';

import { CheckCircle2, Download, Mail, MessageCircle, Printer, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Dialogo } from '@/components/Dialogo';
import { Aviso, Botao } from '@/components/ui';
import { api, formatarMoeda } from '@/lib/api';
import { baixarXmlNota, resultadoEmail, urlNotaNaLista } from '@/lib/nfse';

/**
 * Aviso de NFS-e autorizada, com Imprimir, Baixar XML e Cancelar. Ao fechar, abre a lista de
 * notas emitidas com a nota destacada (lá ela fica guardada para consultar depois).
 * Com `aoCancelar` (já na lista), ao fechar só some e o cancelamento abre ali mesmo.
 */
export function NotaEmitida({
  nota,
  aoFechar,
  aoCancelar,
  titulo = 'NFS-e emitida',
  irParaLista = true,
}: {
  nota: any;
  aoFechar: () => void;
  aoCancelar?: () => void;
  titulo?: string;
  /** Ao fechar, abrir a lista de notas emitidas (falso quando só se abriu uma nota que já existia). */
  irParaLista?: boolean;
}) {
  const naLista = !!aoCancelar || !irParaLista;
  const router = useRouter();
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [enviando, setEnviando] = useState(false);
  const teste = nota.ambiente !== 'producao';
  const fechar = () => {
    aoFechar();
    if (!naLista) router.push(urlNotaNaLista(nota));
  };

  return (
    <Dialogo titulo={titulo} aoFechar={fechar}>
      <div className="flex items-start gap-3">
        <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
        <div className="text-sm">
          <p className="font-medium text-slate-800">
            NFS-e nº {nota.numero} autorizada pelo governo{teste ? ' (ambiente de testes, sem valor fiscal)' : ''}.
          </p>
          {nota.documento && <p className="mt-1 text-slate-600">{nota.documento}</p>}
          <p className="mt-1 text-slate-600">Valor: {formatarMoeda(nota.valor)}</p>
          {nota.chaveAcesso && <p className="mt-1 break-all font-mono text-[11px] text-slate-500">Chave {nota.chaveAcesso}</p>}
        </div>
      </div>
      {(erro || ok) && (
        <div className="mt-3">
          {erro ? <Aviso>{erro}</Aviso> : <Aviso tipo="ok">{ok}</Aviso>}
        </div>
      )}
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <Botao type="button" className="inline-flex items-center justify-center gap-2 sm:col-span-2" onClick={() => window.open(`/imprimir/nfse/${nota.id}`, '_blank')}>
          <Printer className="h-4 w-4" /> Imprimir NFS-e
        </Botao>
        <Botao type="button" variante="secundario" className="inline-flex items-center justify-center gap-2" onClick={() => baixarXmlNota(nota).catch((e) => setErro(e.message))}>
          <Download className="h-4 w-4" /> Baixar XML
        </Botao>
        <Botao
          type="button"
          variante="secundario"
          disabled={enviando}
          className="inline-flex items-center justify-center gap-2"
          onClick={async () => {
            setErro('');
            setOk('');
            setEnviando(true);
            try {
              const r = resultadoEmail(await api(`/nfse/notas/${nota.id}/email`, { metodo: 'POST', corpo: {} }), `NFS-e nº ${nota.numero}`);
              r.tipo === 'ok' ? setOk(r.texto) : setErro(r.texto);
            } catch (e: any) {
              setErro(e.message);
            } finally {
              setEnviando(false);
            }
          }}
        >
          <Mail className="h-4 w-4" /> {enviando ? 'Enviando…' : 'Enviar por e-mail'}
        </Botao>
        <Botao type="button" variante="secundario" disabled className="inline-flex items-center justify-center gap-2" title="Pela API oficial do WhatsApp, em breve">
          <MessageCircle className="h-4 w-4" /> WhatsApp (em breve)
        </Botao>
        <Botao
          type="button"
          variante="secundario"
          className="inline-flex items-center justify-center gap-2 text-red-700"
          onClick={() => {
            aoFechar();
            if (aoCancelar) aoCancelar();
            else router.push(urlNotaNaLista(nota, true));
          }}
        >
          <XCircle className="h-4 w-4" /> Cancelar NFS-e
        </Botao>
      </div>
      <div className="mt-3 flex justify-end">
        <button type="button" className="text-sm text-slate-600 underline" onClick={fechar}>
          {naLista ? 'Fechar' : 'Fechar e ver notas emitidas'}
        </button>
      </div>
    </Dialogo>
  );
}
