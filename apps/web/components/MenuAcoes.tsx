'use client';

import { ChevronDown, LucideIcon } from 'lucide-react';
import { CSSProperties, ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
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

/** Folga entre a lista e o botão / a borda da janela. */
const FOLGA = 8;

/**
 * Botão "Ações" que abre uma lista de opções. No computador abre logo abaixo do
 * botão (ou acima dele, quando não cabe embaixo); no celular sobe do rodapé, com
 * botões grandes para o dedo.
 */
export function MenuAcoes({ acoes, titulo, gatilho, rotulo }: { acoes: Acao[]; titulo?: string; gatilho?: ReactNode; rotulo?: string }) {
  const [aberto, setAberto] = useState(false);
  // topo/base: onde a lista encosta (embaixo ou em cima do botão); altura: o máximo que cabe.
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number; altura: number }>({ right: 0, altura: 0 });
  const botao = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fechar = (e: KeyboardEvent) => e.key === 'Escape' && setAberto(false);
    const rolar = () => setAberto(false);
    // No computador a lista fica presa ao botão: se a página rolar, fecha.
    // A rolagem da própria lista (quando é comprida) não conta.
    const rolou = (e: Event) => {
      if (menu.current && e.target instanceof Node && menu.current.contains(e.target)) return;
      if (window.innerWidth >= 768) setAberto(false);
    };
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
    setPos({ top: r.bottom + 4, right: window.innerWidth - r.right, altura: window.innerHeight - r.bottom - 4 - FOLGA });
    setAberto(true);
  }

  // Depois de abrir, mede a lista: se não couber embaixo do botão e houver mais
  // espaço em cima, abre para cima (como no fim da lista de OS).
  useLayoutEffect(() => {
    if (!aberto || !menu.current || !botao.current || window.innerWidth < 768) return;
    const r = botao.current.getBoundingClientRect();
    const precisa = menu.current.scrollHeight;
    const embaixo = window.innerHeight - r.bottom - 4 - FOLGA;
    const emCima = r.top - 4 - FOLGA;
    const right = window.innerWidth - r.right;
    if (precisa > embaixo && emCima > embaixo) {
      setPos({ bottom: window.innerHeight - r.top + 4, right, altura: emCima });
    } else {
      setPos({ top: r.bottom + 4, right, altura: embaixo });
    }
  }, [aberto]);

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
              ref={menu}
              style={
                {
                  '--topo': pos.top === undefined ? 'auto' : `${pos.top}px`,
                  '--base': pos.bottom === undefined ? 'auto' : `${pos.bottom}px`,
                  '--direita': `${pos.right}px`,
                  '--altura': `${Math.max(pos.altura, 120)}px`,
                } as CSSProperties
              }
              className="fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-y-auto rounded-t-2xl bg-white p-2 pb-6 shadow-2xl md:inset-x-auto md:bottom-[var(--base)] md:right-[var(--direita)] md:top-[var(--topo)] md:max-h-[var(--altura)] md:w-64 md:overflow-y-auto md:rounded-xl md:border md:border-slate-200 md:pb-2 md:shadow-lg"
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
