'use client';

import { ChevronDown, LucideIcon } from 'lucide-react';
import { CSSProperties, ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type Acao = {
  rotulo: string;
  icone: LucideIcon;
  /** Explicação curta embaixo do nome (ex.: "Conclua a OS antes"). */
  dica?: string;
  /** Selo ao lado do nome (ex.: "em breve"). */
  selo?: string;
  desabilitada?: boolean;
  aoClicar: () => void;
};

/**
 * Botão "Ações" que abre uma lista de opções. No computador abre logo abaixo do
 * botão; no celular sobe do rodapé, com botões grandes para o dedo.
 */
export function MenuAcoes({ acoes, titulo, gatilho, rotulo }: { acoes: Acao[]; titulo?: string; gatilho?: ReactNode; rotulo?: string }) {
  const [aberto, setAberto] = useState(false);
  const [pos, setPos] = useState({ top: 0, right: 0 });
  const botao = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fechar = (e: KeyboardEvent) => e.key === 'Escape' && setAberto(false);
    const rolar = () => setAberto(false);
    // No computador a lista fica presa ao botão: se a página rolar, fecha.
    const rolou = () => window.innerWidth >= 768 && setAberto(false);
    window.addEventListener('keydown', fechar);
    window.addEventListener('resize', rolar);
    window.addEventListener('scroll', rolou, true);
    return () => {
      window.removeEventListener('keydown', fechar);
      window.removeEventListener('resize', rolar);
      window.removeEventListener('scroll', rolou, true);
    };
  }, [aberto]);

  function abrir() {
    const r = botao.current!.getBoundingClientRect();
    setPos({ top: r.bottom + 4, right: window.innerWidth - r.right });
    setAberto(true);
  }

  return (
    <>
      <button
        ref={botao}
        type="button"
        onClick={abrir}
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-label={rotulo}
        className={
          gatilho
            ? 'inline-flex items-center gap-1 rounded-full border border-transparent py-0.5 pr-1.5 hover:border-marca/40 hover:bg-marca-clara'
            : 'inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-marca hover:text-marca'
        }
      >
        {gatilho ?? 'Ações'} <ChevronDown className={gatilho ? 'h-3.5 w-3.5 text-slate-500' : 'h-4 w-4'} aria-hidden />
      </button>
      {aberto &&
        createPortal(
          <>
            <div className="fixed inset-0 z-40 bg-black/30 md:bg-transparent" onClick={() => setAberto(false)} />
            <div
              role="menu"
              style={{ '--topo': `${pos.top}px`, '--direita': `${pos.right}px` } as CSSProperties}
              className="fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-y-auto rounded-t-2xl bg-white p-2 pb-6 shadow-2xl md:inset-x-auto md:bottom-auto md:right-[var(--direita)] md:top-[var(--topo)] md:max-h-[calc(100vh-var(--topo)-8px)] md:w-64 md:overflow-y-auto md:rounded-xl md:border md:border-slate-200 md:pb-2 md:shadow-lg"
            >
              {titulo && <div className="px-3 pb-2 pt-1 text-sm font-semibold text-slate-500 md:hidden">{titulo}</div>}
              {acoes.map((a) => (
                <button
                  key={a.rotulo}
                  type="button"
                  role="menuitem"
                  disabled={a.desabilitada}
                  onClick={() => {
                    setAberto(false);
                    a.aoClicar();
                  }}
                  className="flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left text-base hover:bg-marca-clara disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent md:py-2 md:text-sm"
                >
                  <a.icone className="mt-0.5 h-5 w-5 shrink-0 text-marca md:h-4 md:w-4" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      {a.rotulo}
                      {a.selo && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">{a.selo}</span>}
                    </span>
                    {a.dica && <span className="block text-xs text-slate-500">{a.dica}</span>}
                  </span>
                </button>
              ))}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
