'use client';

import { useEffect, useState } from 'react';
import { api, formatarMoeda } from '@/lib/api';
import { Aviso, Botao } from './ui';

const dataBr = (d?: string | null) => (d ? new Date(d + 'T12:00').toLocaleDateString('pt-BR') : '—');
const mesBr = (d?: string | null) => (d ? `${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
const pct = (v?: string | null) => `${Number(v ?? 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
const NOME: Record<string, string> = { IPCA: 'IPCA', IGPM: 'IGP-M', FIXO: 'Percentual fixo', MANUAL: 'Percentual digitado' };

/** Quadro de reajuste anual na tela do contrato: prévia, aplicar agora e histórico. */
export function Reajuste({ contratoId, podeAlterar, aoAplicar }: { contratoId: string; podeAlterar: boolean; aoAplicar: () => void }) {
  const [r, setR] = useState<any>(null);
  const [confirmar, setConfirmar] = useState<'indice' | 'manual' | null>(null);
  const [manual, setManual] = useState('');
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = () => api(`/contratos/${contratoId}/reajuste`).then(setR);
  useEffect(() => {
    carregar();
  }, [contratoId]);

  if (!r || (r.indice === 'NENHUM' && !r.historico.length)) return null;
  const p = r.previa;

  async function aplicar() {
    setOcupado(true);
    setAviso(null);
    try {
      const x = await api(`/contratos/${contratoId}/reajustar`, { metodo: 'POST', corpo: confirmar === 'manual' ? { percentual: manual } : {} });
      setAviso({
        tipo: 'ok',
        texto: `Reajuste de ${pct(x.percentual)} aplicado: de ${formatarMoeda(x.valorAnterior)} para ${formatarMoeda(x.valorNovo)}.${x.parcelasCorrigidas ? ` ${x.parcelasCorrigidas} parcela(s) futura(s) corrigida(s).` : ''}`,
      });
      setConfirmar(null);
      setManual('');
      await carregar();
      aoAplicar();
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-medium">Reajuste anual</h2>
        {r.indice !== 'NENHUM' && (
          <span className="text-sm text-slate-600">
            Próximo: <strong>{dataBr(r.proximoReajuste)}</strong> · {NOME[r.indice]}
          </span>
        )}
      </div>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}

      {r.indice !== 'NENHUM' && (
        <div className="rounded-lg bg-slate-50 p-4 text-sm">
          {p.pronto ? (
            <>
              <p>
                {p.origem === 'FIXO' ? 'Percentual fixo do contrato' : `${NOME[p.origem]} acumulado de ${mesBr(p.periodoInicio)} a ${mesBr(p.periodoFim)}`}:{' '}
                <strong>{pct(p.percentualIndice ?? p.percentual)}</strong>
                {p.percentualIndice && Number(p.percentualIndice) < 0 && ' (índice negativo: o preço é mantido)'}
              </p>
              <p className="mt-1">
                Valor passa de <strong>{formatarMoeda(r.valorAtual)}</strong> para <strong className="text-marca">{formatarMoeda(p.valorNovo)}</strong>.
              </p>
            </>
          ) : (
            <p className="text-slate-600">{p.motivo}. A rotina diária tenta de novo a cada dia a partir do aniversário.</p>
          )}
        </div>
      )}

      {podeAlterar && r.indice !== 'NENHUM' && (
        <div className="flex flex-wrap items-end gap-2">
          {confirmar ? (
            <>
              <span className="text-sm text-slate-700">
                {confirmar === 'manual' ? `Aplicar ${manual}% agora` : 'Aplicar o reajuste agora'} e mudar o preço do contrato?
              </span>
              <Botao type="button" disabled={ocupado} onClick={aplicar}>
                {ocupado ? 'Aplicando…' : 'Confirmar reajuste'}
              </Botao>
              <Botao type="button" variante="secundario" onClick={() => setConfirmar(null)}>
                Voltar
              </Botao>
            </>
          ) : (
            <>
              {p.pronto && (
                <Botao type="button" variante="secundario" onClick={() => setConfirmar('indice')}>
                  Aplicar agora
                </Botao>
              )}
              <label className="text-sm">
                <span className="mb-1 block font-medium text-slate-700">Outro percentual (%)</span>
                <input
                  value={manual}
                  onChange={(e) => setManual(e.target.value)}
                  placeholder="ex.: 5,5"
                  className="w-28 rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20"
                />
              </label>
              <Botao type="button" variante="secundario" disabled={!manual} onClick={() => setConfirmar('manual')}>
                Aplicar percentual
              </Botao>
            </>
          )}
        </div>
      )}

      {r.historico.length > 0 && (
        <table className="tabela-cartoes w-full text-sm">
          <thead className="text-left text-slate-500">
            <tr>
              <th className="py-1 font-medium">Aniversário</th>
              <th className="py-1 font-medium">Origem</th>
              <th className="py-1 text-right font-medium">%</th>
              <th className="py-1 text-right font-medium">De</th>
              <th className="py-1 text-right font-medium">Para</th>
            </tr>
          </thead>
          <tbody>
            {r.historico.map((h: any) => (
              <tr key={h.id} className="border-t">
                <td className="py-2">{dataBr(h.dataBase)}</td>
                <td className="py-2">
                  {NOME[h.origem] ?? h.origem}
                  {h.periodoInicio && <span className="text-slate-500"> ({mesBr(h.periodoInicio)} a {mesBr(h.periodoFim)})</span>}
                </td>
                <td className="py-2 text-right">{pct(h.percentual)}</td>
                <td className="py-2 text-right">{formatarMoeda(h.valorAnterior)}</td>
                <td className="py-2 text-right">{formatarMoeda(h.valorNovo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
