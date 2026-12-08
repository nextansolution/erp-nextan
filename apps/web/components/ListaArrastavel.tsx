'use client';

import { GripVertical } from 'lucide-react';
import { PointerEvent as EventoPonteiro, ReactNode, useRef, useState } from 'react';

/**
 * Lista que se reordena arrastando pela alça (⋮⋮). Funciona com o dedo no
 * celular e com o mouse no computador. Só avisa a nova ordem ao soltar.
 */
export function ListaArrastavel<T>({
  itens,
  chave,
  aoMudar,
  habilitado = true,
  className = '',
  children,
}: {
  itens: T[];
  chave: (i: T) => string;
  aoMudar: (novos: T[]) => void;
  habilitado?: boolean;
  className?: string;
  children: (item: T, alca: ReactNode) => ReactNode;
}) {
  const [ordem, setOrdem] = useState<T[] | null>(null);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const caixas = useRef<Record<string, HTMLDivElement | null>>({});
  const atual = ordem ?? itens;

  function comecar(e: EventoPonteiro, id: string) {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setArrastando(id);
    setOrdem(itens);
  }

  function mover(e: EventoPonteiro) {
    if (!arrastando || !ordem) return;
    const de = ordem.findIndex((i) => chave(i) === arrastando);
    // Para onde ir: o primeiro item cujo meio fica abaixo do dedo.
    let para = ordem.length - 1;
    for (let k = 0; k < ordem.length; k++) {
      const r = caixas.current[chave(ordem[k])]?.getBoundingClientRect();
      if (r && e.clientY < r.top + r.height / 2) {
        para = k > de ? k - 1 : k;
        break;
      }
    }
    if (para !== de) {
      const l = [...ordem];
      const [x] = l.splice(de, 1);
      l.splice(para, 0, x);
      setOrdem(l);
    }
    // Rola a página quando o dedo chega perto da borda da tela.
    if (e.clientY < 80) window.scrollBy(0, -12);
    else if (e.clientY > window.innerHeight - 80) window.scrollBy(0, 12);
  }

  function soltar() {
    if (!arrastando) return;
    const mudou = ordem && ordem.some((i, k) => chave(i) !== chave(itens[k]));
    setArrastando(null);
    setOrdem(null);
    if (mudou) aoMudar(ordem!);
  }

  return (
    <div className={className}>
      {atual.map((item) => {
        const id = chave(item);
        const alca = habilitado ? (
          <button
            type="button"
            aria-label="Arrastar para mudar a ordem"
            title="Arraste para mudar a ordem"
            className="cursor-grab touch-none rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing"
            onPointerDown={(e) => comecar(e, id)}
            onPointerMove={mover}
            onPointerUp={soltar}
            onPointerCancel={soltar}
          >
            <GripVertical className="h-5 w-5" aria-hidden />
          </button>
        ) : null;
        return (
          <div
            key={id}
            ref={(el) => {
              caixas.current[id] = el;
            }}
            className={arrastando === id ? 'relative z-10 rounded-xl opacity-80 shadow-lg ring-2 ring-marca/40' : ''}
          >
            {children(item, alca)}
          </div>
        );
      })}
    </div>
  );
}
