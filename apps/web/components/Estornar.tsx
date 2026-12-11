'use client';

import { useEffect, useState } from 'react';
import { Dialogo } from '@/components/Dialogo';
import { Aviso, Botao, Campo } from '@/components/ui';
import { api, formatarMoeda } from '@/lib/api';

type Previa = {
  tipo: 'OS' | 'PEDIDO' | 'LANCAMENTO';
  documento: string;
  contas: number;
  pagas: number;
  valorPago: string;
  boletos: number;
  notas: { id: string; numero: string | null; status: string }[];
  motivoNota: string;
};

export type ResultadoEstorno = { documento: string; contasCanceladas: number; recebidasEstornadas: number; notasCanceladas: string[] };

/** Frase curta do que foi estornado, para o aviso de sucesso. */
export function textoEstorno(r: ResultadoEstorno) {
  const partes = [`${r.contasCanceladas} conta(s) a receber cancelada(s)`];
  if (r.notasCanceladas.length) partes.push(`NFS-e nº ${r.notasCanceladas.join(', ')} cancelada(s) no governo`);
  return `${r.documento} estornado: ${partes.join(' e ')}.`;
}

/**
 * Confirmação do estorno: mostra tudo o que vai ser desfeito (contas, recebimentos, boletos,
 * NFS-e e o documento) antes de confirmar. `caminho` é a OS, o pedido ou a conta a receber,
 * por exemplo `/ordens-servico/<id>` ou `/lancamentos/<id>`.
 */
export function Estornar({ caminho, aoFechar, aoEstornar }: { caminho: string; aoFechar: () => void; aoEstornar: (r: ResultadoEstorno) => void }) {
  const [previa, setPrevia] = useState<Previa | null>(null);
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    api<Previa>(`${caminho}/estorno`)
      .then((p) => {
        setPrevia(p);
        setMotivo(p.motivoNota);
      })
      .catch((e) => setErro(e.message));
  }, [caminho]);

  async function confirmar() {
    setErro('');
    setOcupado(true);
    try {
      const r = await api<any>(`${caminho}/estornar`, { metodo: 'POST', corpo: { motivoNota: motivo } });
      aoEstornar(r.estorno ?? r);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  const notas = previa?.notas ?? [];
  const pendente = notas.some((n) => n.status === 'PENDENTE');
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
            {notas.map((n) => (
              <li key={n.id}>
                {n.status === 'PENDENTE' ? (
                  <span className="text-red-700">A NFS-e ainda está aguardando o governo: use "Atualizar" em Fiscal › NFS-e antes de estornar.</span>
                ) : (
                  <>
                    A <b>NFS-e nº {n.numero}</b> é cancelada no governo.
                  </>
                )}
              </li>
            ))}
            {previa.tipo === 'OS' && <li>A OS volta para concluída, pronta para corrigir e faturar de novo.</li>}
            {previa.tipo === 'PEDIDO' && <li>O pedido volta para aprovado, pronto para corrigir e faturar de novo.</li>}
          </ul>
          {previa.pagas > 0 && (
            <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
              O dinheiro que o cliente já pagou não volta sozinho. Se precisar devolver, faça a devolução pelo banco.
            </p>
          )}
          {notas.some((n) => n.status === 'EMITIDA') && (
            <Campo className="mt-3" rotulo="Motivo do cancelamento da nota (vai para o governo)" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={255} />
          )}
        </>
      )}
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Botao type="button" variante="secundario" onClick={aoFechar}>
          Voltar
        </Botao>
        <Botao type="button" variante="perigo" disabled={!previa || pendente || ocupado} onClick={confirmar}>
          {ocupado ? 'Estornando…' : 'Sim, estornar'}
        </Botao>
      </div>
    </Dialogo>
  );
}
