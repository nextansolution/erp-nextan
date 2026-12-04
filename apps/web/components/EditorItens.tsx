'use client';

import { formatarMoeda } from '@/lib/api';
import { Campo, Selecao } from './ui';

export type ItemLinha = { itemId: string | null; descricao: string; quantidade: string; valorUnitario: string };
export const LINHA_VAZIA: ItemLinha = { itemId: null, descricao: '', quantidade: '1', valorUnitario: '' };
/** Aceita "1.234,56" ou "1234.56". */
export const num = (v: string) => Number(String(v).includes(',') ? String(v).replace(/\./g, '').replace(',', '.') : v) || 0;
export const totalItens = (itens: ItemLinha[]) => itens.reduce((s, i) => s + Math.round(num(i.quantidade) * num(i.valorUnitario) * 100) / 100, 0);

/** Lista de itens (produtos/serviços do catálogo ou livres) usada em OS e pedidos. */
export function EditorItens({ itens, catalogo, onChange, travado = false }: { itens: ItemLinha[]; catalogo: any[]; onChange: (i: ItemLinha[]) => void; travado?: boolean }) {
  const set = (n: number, c: Partial<ItemLinha>) => onChange(itens.map((i, k) => (k === n ? { ...i, ...c } : i)));
  return (
    <div className="space-y-2">
      {itens.map((i, n) => (
        <div key={n} className="grid items-end gap-2 md:grid-cols-12">
          <Selecao
            rotulo={n === 0 ? 'Do catálogo' : ''}
            className="md:col-span-3"
            disabled={travado}
            value={i.itemId ?? ''}
            onChange={(e) => {
              const c = catalogo.find((x) => x.id === e.target.value);
              set(n, c ? { itemId: c.id, descricao: c.descricao, valorUnitario: Number(c.preco).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) } : { itemId: null });
            }}
          >
            <option value="">Livre</option>
            {catalogo.map((c) => (
              <option key={c.id} value={c.id}>
                {c.codigo} · {c.descricao}
              </option>
            ))}
          </Selecao>
          <Campo rotulo={n === 0 ? 'Descrição' : ''} className="md:col-span-4" required disabled={travado} value={i.descricao} onChange={(e) => set(n, { descricao: e.target.value })} />
          <Campo rotulo={n === 0 ? 'Qtd.' : ''} className="md:col-span-1" disabled={travado} value={i.quantidade} onChange={(e) => set(n, { quantidade: e.target.value })} />
          <Campo rotulo={n === 0 ? 'Valor unitário' : ''} className="md:col-span-2" required disabled={travado} value={i.valorUnitario} onChange={(e) => set(n, { valorUnitario: e.target.value })} />
          <div className="py-2 text-right text-sm md:col-span-1">{formatarMoeda(num(i.quantidade) * num(i.valorUnitario))}</div>
          {!travado && (
            <button type="button" className="py-2 text-sm text-red-700 md:col-span-1" onClick={() => onChange(itens.filter((_, k) => k !== n))}>
              Remover
            </button>
          )}
        </div>
      ))}
      {!travado && (
        <button type="button" className="text-sm text-marca underline" onClick={() => onChange([...itens, { ...LINHA_VAZIA }])}>
          + Adicionar item
        </button>
      )}
    </div>
  );
}
