'use client';

import { formatarMoeda } from '@/lib/api';
import { Campo, Selecao } from './ui';

export type ItemLinha = { itemId: string | null; tipo?: 'SERVICO' | 'PRODUTO'; descricao: string; quantidade: string; valorUnitario: string };
export const LINHA_VAZIA: ItemLinha = { itemId: null, descricao: '', quantidade: '1', valorUnitario: '' };
/** Aceita "1.234,56" ou "1234.56". */
export const num = (v: string) => Number(String(v).includes(',') ? String(v).replace(/\./g, '').replace(',', '.') : v) || 0;
export const totalItens = (itens: ItemLinha[]) => itens.reduce((s, i) => s + Math.round(num(i.quantidade) * num(i.valorUnitario) * 100) / 100, 0);

/**
 * Lista de itens (produtos/serviços do catálogo ou livres) usada em OS e pedidos.
 * No celular cada item vira um cartão com todos os rótulos; no computador, uma linha.
 */
export function EditorItens({
  itens,
  catalogo,
  onChange,
  travado = false,
  tipo,
}: {
  itens: ItemLinha[];
  catalogo: any[];
  onChange: (i: ItemLinha[]) => void;
  travado?: boolean;
  /** Só serviços ou só produtos: filtra o catálogo e marca as linhas novas. */
  tipo?: 'SERVICO' | 'PRODUTO';
}) {
  const opcoes = tipo ? catalogo.filter((c) => c.tipo === tipo) : catalogo;
  const rotuloCatalogo = tipo === 'SERVICO' ? 'Serviço cadastrado' : tipo === 'PRODUTO' ? 'Produto cadastrado' : 'Do catálogo';
  const set = (n: number, c: Partial<ItemLinha>) => onChange(itens.map((i, k) => (k === n ? { ...i, ...c } : i)));
  // Rótulo sempre visível no celular; no computador só na primeira linha.
  const rot = (n: number) => (n === 0 ? '' : 'md:hidden');
  return (
    <div className="space-y-3 md:space-y-2">
      {itens.map((i, n) => (
        <div key={n} className="grid grid-cols-2 items-end gap-2 rounded-lg border border-slate-200 p-3 md:grid-cols-12 md:rounded-none md:border-0 md:p-0">
          <Selecao
            rotulo={rotuloCatalogo}
            classeRotulo={rot(n)}
            className="col-span-2 md:col-span-3"
            disabled={travado}
            value={i.itemId ?? ''}
            onChange={(e) => {
              const c = opcoes.find((x) => x.id === e.target.value);
              set(n, c ? { itemId: c.id, descricao: c.descricao, valorUnitario: Number(c.preco).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) } : { itemId: null });
            }}
          >
            <option value="">Livre</option>
            {opcoes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.codigo} · {c.descricao}
              </option>
            ))}
          </Selecao>
          <Campo rotulo="Descrição" classeRotulo={rot(n)} className="col-span-2 md:col-span-4" required disabled={travado} value={i.descricao} onChange={(e) => set(n, { descricao: e.target.value })} />
          <Campo rotulo="Qtd." classeRotulo={rot(n)} inputMode="decimal" className="md:col-span-1" disabled={travado} value={i.quantidade} onChange={(e) => set(n, { quantidade: e.target.value })} />
          <Campo rotulo="Valor unitário" classeRotulo={rot(n)} inputMode="decimal" className="md:col-span-2" required disabled={travado} value={i.valorUnitario} onChange={(e) => set(n, { valorUnitario: e.target.value })} />
          <div className="py-2 text-sm font-medium md:col-span-1 md:text-right md:font-normal">{formatarMoeda(num(i.quantidade) * num(i.valorUnitario))}</div>
          {!travado ? (
            <button type="button" className="py-2 text-right text-sm text-red-700 md:col-span-1" onClick={() => onChange(itens.filter((_, k) => k !== n))}>
              Remover
            </button>
          ) : (
            <div />
          )}
        </div>
      ))}
      {!travado && (
        <button type="button" className="py-2 text-sm font-medium text-marca underline" onClick={() => onChange([...itens, { ...LINHA_VAZIA, ...(tipo ? { tipo } : {}) }])}>
          {tipo === 'SERVICO' ? '+ Adicionar serviço' : tipo === 'PRODUTO' ? '+ Adicionar produto' : '+ Adicionar item'}
        </button>
      )}
    </div>
  );
}
