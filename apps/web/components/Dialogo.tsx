'use client';

import { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Janela por cima da tela (no celular ocupa a parte de baixo, como as Ações). */
export function Dialogo({ titulo, children, aoFechar }: { titulo: string; children: ReactNode; aoFechar: () => void }) {
  return createPortal(
    <>
      <div className="fixed inset-0 z-40 bg-black/40" onClick={aoFechar} />
      <div
        role="dialog"
        aria-label={titulo}
        className="fixed inset-x-0 bottom-0 z-50 max-h-[90vh] overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl md:inset-x-auto md:bottom-auto md:left-1/2 md:top-24 md:w-[32rem] md:-translate-x-1/2 md:rounded-xl"
      >
        <h2 className="mb-3 text-lg font-semibold">{titulo}</h2>
        {children}
      </div>
    </>,
    document.body,
  );
}
