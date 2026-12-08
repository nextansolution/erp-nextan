'use client';

import { BarraSalvar } from '@/components/BarraSalvar';
import { CalendarDays, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Campo, Selecao, Selo } from '@/components/ui';
import { api, ErroApi } from '@/lib/api';
import { dataCurta, datasDoMeio, descreverDias, FORMAS, lerDias, MeioPagamento, SUGESTOES_MEIOS } from '@/lib/pagamento';

type Rascunho = { id?: string; nome: string; forma: string; diasTexto: string; qtd: string; primeira: string; intervalo: string };
const VAZIO: Rascunho = { nome: '', forma: 'BOLETO', diasTexto: '', qtd: '3', primeira: '30', intervalo: '30' };

/** Configurações > Financeiro: meios de pagamento com as parcelas e os prazos em dias. */
export default function MeiosPagamento() {
  const [lista, setLista] = useState<MeioPagamento[] | null>(null);
  const [editando, setEditando] = useState<Rascunho | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);

  const carregar = () => api('/meios-pagamento').then(setLista);
  useEffect(() => {
    carregar();
  }, []);

  if (!lista) return <p className="text-sm text-slate-500">Carregando…</p>;

  const dias = editando ? lerDias(editando.diasTexto) : [];
  const diasValidos = dias.length > 0 && dias.every((d) => Number.isInteger(d) && d >= 0);

  /** Monta os prazos a partir de "quantas parcelas, a 1ª em X dias, de Y em Y dias". */
  function gerar() {
    if (!editando) return;
    const n = Math.max(1, Math.min(60, Number(editando.qtd) || 1));
    const p = Math.max(0, Number(editando.primeira) || 0);
    const i = Math.max(1, Number(editando.intervalo) || 30);
    setEditando({ ...editando, diasTexto: Array.from({ length: n }, (_, k) => p + k * i).join('/') });
  }

  async function salvar() {
    if (!editando) return;
    setAviso(null);
    setCampos({});
    setOcupado(true);
    try {
      const corpo = { nome: editando.nome, forma: editando.forma, dias };
      if (editando.id) await api(`/meios-pagamento/${editando.id}`, { metodo: 'PATCH', corpo });
      else await api('/meios-pagamento', { metodo: 'POST', corpo });
      setEditando(null);
      setAviso({ tipo: 'ok', texto: 'Meio de pagamento salvo. Já aparece na OS e no pedido.' });
      carregar();
    } catch (e: any) {
      if (e instanceof ErroApi) setCampos(e.campos);
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  async function alternar(m: MeioPagamento) {
    setAviso(null);
    try {
      await api(`/meios-pagamento/${m.id}`, { metodo: 'PATCH', corpo: { ativo: !m.ativo } });
      carregar();
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    }
  }

  async function adicionarSugestoes() {
    setOcupado(true);
    try {
      for (const s of SUGESTOES_MEIOS) await api('/meios-pagamento', { metodo: 'POST', corpo: s });
      setAviso({ tipo: 'ok', texto: 'Sugestões adicionadas. Mude ou inative as que não usar.' });
      carregar();
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="space-y-4">
      <Cabecalho titulo="Meios de pagamento">
        {!editando && (
          <Botao onClick={() => setEditando({ ...VAZIO })}>
            <span className="inline-flex items-center gap-1">
              <Plus className="h-4 w-4" aria-hidden /> Novo
            </span>
          </Botao>
        )}
      </Cabecalho>
      <p className="text-sm text-slate-600">
        Cadastre como a empresa recebe: a forma (Pix, boleto, cartão…) e o prazo de cada parcela em dias, contados do dia do faturamento. Ex.: &quot;7/14/21&quot; são 3 parcelas, com 7, 14 e 21 dias. Use 0 para
        entrada ou à vista. Na OS e no pedido você escolhe um destes, ou marca as datas no calendário quando nenhum servir.
      </p>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}

      {editando && (
        <section className="space-y-4 rounded-xl border border-marca/30 bg-white p-4 shadow-sm sm:p-6">
          <h2 className="font-medium">{editando.id ? 'Alterar meio de pagamento' : 'Novo meio de pagamento'}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <Campo rotulo="Nome" placeholder="Ex.: 7/14/21 no boleto" value={editando.nome} onChange={(e) => setEditando({ ...editando, nome: e.target.value })} erro={campos.nome} />
            <Selecao rotulo="Forma" value={editando.forma} onChange={(e) => setEditando({ ...editando, forma: e.target.value })}>
              {Object.entries(FORMAS).map(([v, r]) => (
                <option key={v} value={v}>
                  {r}
                </option>
              ))}
            </Selecao>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <p className="mb-2 text-sm font-medium text-slate-700">Gerar parcelas iguais</p>
            <div className="grid grid-cols-3 items-end gap-3 md:flex">
              <Campo rotulo="Parcelas" type="number" inputMode="numeric" min={1} max={60} className="md:w-28" value={editando.qtd} onChange={(e) => setEditando({ ...editando, qtd: e.target.value })} />
              <Campo rotulo="1ª em (dias)" type="number" inputMode="numeric" min={0} className="md:w-28" value={editando.primeira} onChange={(e) => setEditando({ ...editando, primeira: e.target.value })} />
              <Campo rotulo="Intervalo (dias)" type="number" inputMode="numeric" min={1} className="md:w-28" value={editando.intervalo} onChange={(e) => setEditando({ ...editando, intervalo: e.target.value })} />
              <Botao type="button" variante="secundario" className="col-span-3 md:col-span-1" onClick={gerar}>
                Gerar
              </Botao>
            </div>
          </div>
          <div>
            <Campo
              rotulo="Prazos em dias (separe com /)"
              inputMode="numeric"
              placeholder="Ex.: 7/14/21"
              value={editando.diasTexto}
              onChange={(e) => setEditando({ ...editando, diasTexto: e.target.value })}
              erro={campos.dias}
            />
            {diasValidos && (
              <p className="mt-2 flex flex-wrap items-center gap-1 text-xs text-slate-500">
                <CalendarDays className="h-4 w-4" aria-hidden /> Faturando hoje: {dias.length} parcela{dias.length > 1 ? 's' : ''} em {datasDoMeio([...dias].sort((a, b) => a - b)).map(dataCurta).join(', ')}
              </p>
            )}
          </div>
          <BarraSalvar embutida>
            <Botao type="button" variante="secundario" onClick={() => setEditando(null)}>
              Voltar
            </Botao>
            <Botao type="button" disabled={ocupado || !diasValidos || !editando.nome.trim()} onClick={salvar}>
              {ocupado ? 'Salvando…' : 'Salvar'}
            </Botao>
          </BarraSalvar>
        </section>
      )}

      {!lista.length && !editando && (
        <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
          <p>Nenhum meio de pagamento ainda.</p>
          <Botao type="button" variante="secundario" className="mt-3" disabled={ocupado} onClick={adicionarSugestoes}>
            Adicionar os mais usados (Pix, 7 dias, 21 dias, 7/14/21…)
          </Botao>
        </div>
      )}

      {lista.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="tabela-cartoes w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="p-3">Nome</th>
                <th className="p-3">Forma</th>
                <th className="p-3">Parcelas</th>
                <th className="p-3">Prazos</th>
                <th className="p-3">Situação</th>
                <th className="p-3">
                  <span className="sr-only">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {lista.map((m) => (
                <tr key={m.id} className={`border-t ${m.ativo ? '' : 'text-slate-400'}`}>
                  <td className="p-3 font-medium">{m.nome}</td>
                  <td className="p-3">{FORMAS[m.forma] ?? m.forma}</td>
                  <td className="p-3">{m.dias.length}x</td>
                  <td className="p-3">{descreverDias(m.dias)}</td>
                  <td className="p-3">
                    <Selo texto={m.ativo ? 'Ativo' : 'Inativo'} cor={m.ativo ? 'verde' : 'cinza'} />
                  </td>
                  <td className="p-3 text-right">
                    <span className="inline-flex gap-3">
                      <button
                        type="button"
                        className="text-marca hover:underline"
                        onClick={() => setEditando({ ...VAZIO, id: m.id, nome: m.nome, forma: m.forma, diasTexto: m.dias.join('/') })}
                      >
                        Alterar
                      </button>
                      <button type="button" className="text-slate-500 hover:underline" onClick={() => alternar(m)}>
                        {m.ativo ? 'Inativar' : 'Reativar'}
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
