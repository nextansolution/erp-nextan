'use client';

import { ReactNode } from 'react';

const CLASSE_TEXTO = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 disabled:bg-slate-50';

/** Caixa de texto de várias linhas com o mesmo visual dos campos; `alca` é a alça de arrastar. */
export function CampoTexto({
  rotulo,
  valor,
  aoMudar,
  erro,
  dica,
  selo,
  alca,
  linhas = 4,
  ...p
}: {
  rotulo: string;
  valor: string;
  aoMudar: (v: string) => void;
  erro?: string;
  dica?: string;
  selo?: ReactNode;
  alca?: ReactNode;
  linhas?: number;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}) {
  return (
    <div className={`text-sm ${p.className ?? ''}`}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={`campo-${rotulo}`} className="flex items-center gap-2 font-medium text-slate-700">
          {rotulo}
          {selo}
        </label>
        {alca}
      </div>
      <textarea id={`campo-${rotulo}`} rows={linhas} required={p.required} disabled={p.disabled} placeholder={p.placeholder} value={valor} onChange={(e) => aoMudar(e.target.value)} className={CLASSE_TEXTO} />
      {dica && <span className="mt-1 block text-xs text-slate-500">{dica}</span>}
      {erro && <span className="mt-1 block text-xs text-red-600">{erro}</span>}
    </div>
  );
}

/** Põe os campos na ordem salva pela empresa; os que não estão na ordem vão para o fim, na ordem padrão. */
export function ordenarCampos<T extends { id: string }>(campos: T[], ordem: string[] | undefined): T[] {
  const pos = new Map((ordem ?? []).map((id, k) => [id, k]));
  return campos
    .map((c, k) => ({ c, k: pos.has(c.id) ? pos.get(c.id)! : 1000 + k }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.c);
}

export const SELO_EQUIPE = <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-normal text-amber-800">só a equipe vê</span>;

/** Blocos de texto da impressão, na ordem que a empresa arrastou (os vazios ficam de fora, menos os obrigatórios). */
export function blocosImpressos(
  blocos: {
    id: string;
    rotulo: string;
    texto?: string | null;
    sempre?: boolean;
  }[],
  ordem: string[] | undefined,
) {
  return ordenarCampos(blocos, ordem).filter((b) => b.sempre || b.texto);
}
