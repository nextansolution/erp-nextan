'use client';

import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ListaArrastavel } from '@/components/ListaArrastavel';
import { Aviso, Botao, Cabecalho, Campo } from '@/components/ui';
import { api } from '@/lib/api';
import { CampoObservacao } from '@/lib/os';

const novoId = () => Math.random().toString(36).slice(2, 10);
const SUGESTOES = ['Senha do equipamento', 'Acessórios deixados', 'Nº de série', 'Estado do equipamento', 'Local de entrega', 'Contato no local'];

function Marca({ marcado, aoMudar, rotulo }: { marcado: boolean; aoMudar: (v: boolean) => void; rotulo: string }) {
  return (
    <label className="flex items-center gap-2 py-1 text-sm">
      <input type="checkbox" className="h-5 w-5 accent-marca" checked={marcado} onChange={(e) => aoMudar(e.target.checked)} />
      {rotulo}
    </label>
  );
}

/** A empresa cria as próprias observações (ex.: "Senha do equipamento") que aparecem na OS e/ou no pedido. */
export default function Observacoes() {
  const [lista, setLista] = useState<CampoObservacao[] | null>(null);
  const [aviso, setAviso] = useState<{
    tipo: 'erro' | 'ok';
    texto: string;
  } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    api('/empresa').then((e) => setLista(e.camposObservacao ?? []));
  }, []);

  if (!lista) return <p className="text-sm text-slate-500">Carregando…</p>;

  const mudar = (n: number, c: Partial<CampoObservacao>) => setLista(lista.map((x, k) => (k === n ? { ...x, ...c } : x)));
  const adicionar = (rotulo = '') => setLista([...lista, { id: novoId(), rotulo, emOs: true, emPedido: false, imprimir: true }]);

  async function salvar() {
    setAviso(null);
    setOcupado(true);
    try {
      const e = await api('/empresa', {
        metodo: 'PATCH',
        corpo: { camposObservacao: lista!.filter((c) => c.rotulo.trim()) },
      });
      setLista(e.camposObservacao);
      setAviso({
        tipo: 'ok',
        texto: 'Observações salvas. Já aparecem nas OS e pedidos.',
      });
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  const sugestoes = SUGESTOES.filter((s) => !lista.some((c) => c.rotulo.toLowerCase() === s.toLowerCase()));

  return (
    <div className="space-y-4 pb-24 md:pb-0">
      <Cabecalho titulo="Observações da OS e do pedido">
        <Botao className="hidden md:block" disabled={ocupado} onClick={salvar}>
          Salvar
        </Botao>
      </Cabecalho>
      <p className="text-sm text-slate-600">
        Crie os campos de observação que a sua equipe precisa preencher. Cada um vira uma caixa de texto na OS, no pedido ou nos dois. Desmarque &quot;Sai na impressão&quot; para deixar só para a equipe. Arraste pela
        alça ⋮⋮ para mudar a ordem.
      </p>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}

      {!lista.length && <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Nenhuma observação criada ainda.</p>}

      <ListaArrastavel className="space-y-3" itens={lista} chave={(c) => c.id} aoMudar={setLista}>
        {(c, alca) => {
          const n = lista.indexOf(c);
          return (
            <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-end gap-2">
                <div className="pb-1.5">{alca}</div>
                <Campo rotulo={`Observação ${n + 1}`} className="min-w-0 flex-1" placeholder="Ex.: Senha do equipamento" maxLength={60} value={c.rotulo} onChange={(e) => mudar(n, { rotulo: e.target.value })} />
                <button type="button" aria-label="Remover" onClick={() => setLista(lista.filter((_, k) => k !== n))} className="rounded-lg border border-red-200 p-2.5 text-red-700">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-2 flex flex-wrap gap-x-6">
                <Marca rotulo="Na OS" marcado={c.emOs} aoMudar={(v) => mudar(n, { emOs: v })} />
                <Marca rotulo="No pedido" marcado={c.emPedido} aoMudar={(v) => mudar(n, { emPedido: v })} />
                <Marca rotulo="Sai na impressão" marcado={c.imprimir} aoMudar={(v) => mudar(n, { imprimir: v })} />
              </div>
              {!c.emOs && !c.emPedido && <p className="mt-1 text-xs text-amber-700">Marque OS ou pedido, senão ela não aparece em lugar nenhum.</p>}
            </div>
          );
        }}
      </ListaArrastavel>

      <div className="flex flex-wrap items-center gap-2">
        <Botao type="button" variante="secundario" onClick={() => adicionar()}>
          + Nova observação
        </Botao>
        {sugestoes.length > 0 && <span className="text-xs text-slate-500">Sugestões:</span>}
        {sugestoes.map((s) => (
          <button key={s} type="button" onClick={() => adicionar(s)} className="rounded-full border border-marca/30 px-3 py-1 text-xs text-marca hover:bg-marca-clara">
            + {s}
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-500">Remover uma observação só tira o campo das telas: o que já foi escrito nas OS e pedidos fica guardado.</p>

      <div className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white px-4 py-3 md:hidden">
        <Botao className="w-full py-3" disabled={ocupado} onClick={salvar}>
          Salvar
        </Botao>
      </div>
    </div>
  );
}
