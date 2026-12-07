'use client';

import { CampoObservacao } from '@/lib/os';

/** Caixas das observações criadas pela empresa em Configurações. */
export function ObservacoesExtras({
  campos,
  valores,
  aoMudar,
  travado,
}: {
  campos: CampoObservacao[];
  valores: Record<string, string>;
  aoMudar: (v: Record<string, string>) => void;
  travado?: boolean;
}) {
  if (!campos.length) return null;
  return (
    <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 md:grid-cols-2">
      <h2 className="font-medium md:col-span-2">Observações</h2>
      {campos.map((c) => (
        <label key={c.id} className="block text-sm">
          <span className="mb-1 flex items-center gap-2 font-medium text-slate-700">
            {c.rotulo}
            {!c.imprimir && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-normal text-amber-800">só a equipe vê</span>}
          </span>
          <textarea
            rows={2}
            disabled={travado}
            value={valores[c.id] ?? ''}
            onChange={(e) => aoMudar({ ...valores, [c.id]: e.target.value })}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 disabled:bg-slate-50"
          />
        </label>
      ))}
    </section>
  );
}

/** Observações que saem na impressão, já com o nome do campo. */
export function observacoesImpressas(campos: CampoObservacao[] | undefined, valores: Record<string, string> | undefined, onde: 'emOs' | 'emPedido') {
  return (campos ?? []).filter((c) => c[onde] && c.imprimir && valores?.[c.id]).map((c) => ({ rotulo: c.rotulo, texto: valores![c.id] }));
}
