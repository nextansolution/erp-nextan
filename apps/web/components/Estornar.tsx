'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Dialogo } from '@/components/Dialogo';
import { Aviso, Botao } from '@/components/ui';
import { api, formatarMoeda } from '@/lib/api';

type Previa = {
  tipo: 'OS' | 'PEDIDO' | 'LANCAMENTO';
  documento: string;
  contas: number;
  pagas: number;
  valorPago: string;
  boletos: number;
  notas: Nota[];
};
type Nota = { id: string; numero: string | null; status: string };

export type ResultadoEstorno = { documento: string; contasCanceladas: number; recebidasEstornadas: number; notasParaCancelar: Nota[] };

const nomeNotas = (notas: Nota[]) => (notas.length === 1 ? 'a NFS-e' : 'as NFS-e') + ' nº ' + notas.map((n) => n.numero ?? `(DPS pendente)`).join(', ');

/** Frase curta do que foi estornado, para o aviso de sucesso. A nota é lembrada: ela é cancelada à parte. */
export function textoEstorno(r: ResultadoEstorno) {
  const base = `${r.documento} estornado: ${r.contasCanceladas} conta(s) a receber cancelada(s).`;
  if (!r.notasParaCancelar?.length) return base;
  return `${base} Agora cancele ${nomeNotas(r.notasParaCancelar)} em Fiscal › NFS-e (o governo só aceita o cancelamento dentro do prazo).`;
}

/**
 * Confirmação do estorno: mostra tudo o que vai ser desfeito (contas, recebimentos, boletos
 * e o documento) e avisa a NFS-e, que é cancelada à parte em Fiscal › NFS-e, antes de confirmar. `caminho` é a OS, o pedido ou a conta a receber,
 * por exemplo `/ordens-servico/<id>` ou `/lancamentos/<id>`.
 */
export function Estornar({ caminho, aoFechar, aoEstornar }: { caminho: string; aoFechar: () => void; aoEstornar: (r: ResultadoEstorno) => void }) {
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  /** Estorno feito, mas com NFS-e para cancelar: a janela fica aberta lembrando. */
  const [feito, setFeito] = useState<ResultadoEstorno | null>(null);

  useEffect(() => {
    api<Previa>(`${caminho}/estorno`)
      .then(setPrevia)
      .catch((e) => setErro(e.message));
  }, [caminho]);

  async function confirmar() {
    setErro('');
    setOcupado(true);
    try {
      const r = await api<any>(`${caminho}/estornar`, { metodo: 'POST', corpo: {} });
      const res: ResultadoEstorno = r.estorno ?? r;
      if (res.notasParaCancelar?.length) setFeito(res);
      else aoEstornar(res);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  const notas = previa?.notas ?? [];
  if (feito)
    return (
      <Dialogo titulo={`${feito.documento} estornado`} aoFechar={() => aoEstornar(feito)}>
        <p className="text-sm text-slate-700">
          {feito.contasCanceladas} conta(s) a receber cancelada(s)
          {feito.recebidasEstornadas > 0 ? `, ${feito.recebidasEstornadas} delas já recebida(s)` : ''}.
        </p>
        <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <b>Falta cancelar {nomeNotas(feito.notasParaCancelar)}.</b> Cancele direto em Fiscal › NFS-e. O governo só aceita o cancelamento dentro do prazo; fora dele, fale com a prefeitura ou o contador.
        </div>
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Botao type="button" variante="secundario" onClick={() => aoEstornar(feito)}>
            Depois
          </Botao>
          <Link href="/fiscal/nfse" className="fundo-marca rounded-lg px-4 py-2 text-center text-sm font-semibold text-white shadow-sm hover:brightness-110">
            Ir para Fiscal › NFS-e
          </Link>
        </div>
      </Dialogo>
    );
  return (
    <Dialogo titulo={previa ? `Estornar ${previa.documento}?` : 'Estornar'} aoFechar={aoFechar}>
      {erro && <Aviso>{erro}</Aviso>}
      {!previa ? (
        <p className="text-sm text-slate-500">{erro ? 'Não foi possível ver o que será estornado.' : 'Vendo o que está ligado…'}</p>
      ) : (
        <>
          <p className="text-sm text-slate-600">Tudo o que está ligado é desfeito de uma vez:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
            <li>
              {previa.contas} conta(s) a receber ficam canceladas
              {previa.pagas > 0 && (
                <>
                  , inclusive <b>{previa.pagas} já recebida(s) ({formatarMoeda(previa.valorPago)})</b>
                </>
              )}
              .
            </li>
            {previa.boletos > 0 && <li>{previa.boletos} boleto(s)/Pix em aberto são cancelados no banco.</li>}
            {previa.tipo === 'OS' && <li>A OS volta para concluída, pronta para corrigir e faturar de novo.</li>}
            {previa.tipo === 'PEDIDO' && <li>O pedido volta para aprovado, pronto para corrigir e faturar de novo.</li>}
          </ul>
          {previa.pagas > 0 && (
            <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              O dinheiro que o cliente já pagou não volta sozinho. Se precisar devolver, faça a devolução pelo banco.
            </p>
          )}
          {notas.length > 0 && (
            <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <b>A nota fiscal não é cancelada aqui.</b> Depois do estorno, cancele {nomeNotas(notas)} em{' '}
              <Link href="/fiscal/nfse" className="font-medium underline">
                Fiscal › NFS-e
              </Link>
              . O governo só aceita o cancelamento dentro do prazo; fora dele, fale com a prefeitura ou o contador.
            </div>
          )}
        </>
      )}
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Botao type="button" variante="secundario" onClick={aoFechar}>
          Voltar
        </Botao>
        <Botao type="button" variante="perigo" disabled={!previa || ocupado} onClick={confirmar}>
          {ocupado ? 'Estornando…' : 'Sim, estornar'}
        </Botao>
      </div>
    </Dialogo>
  );
}
