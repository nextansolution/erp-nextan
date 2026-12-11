import { ReactNode } from 'react';

/**
 * Barra com o botão Salvar flutuante: fica sempre no rodapé da tela (também no
 * celular), mesmo quando o formulário é curto, para ninguém procurar o botão.
 * Regra do ERP: toda tela com formulário usa esta barra no fim do <form>.
 *
 * embutida: para formulários dentro de um cartão (ex.: editar uma linha da lista);
 * aí a barra fica presa no rodapé só enquanto o cartão está à vista.
 */
export function BarraSalvar({ children, resumo, embutida = false }: { children: ReactNode; resumo?: ReactNode; embutida?: boolean }) {
  const conteudo = (
    <>
      {resumo && <div className="mr-auto text-sm">{resumo}</div>}
      <div className={`flex flex-1 justify-end gap-2 ${resumo ? 'flex-none' : ''} [&>button]:flex-1 [&>button]:py-3 md:[&>button]:flex-none md:[&>button]:py-2`}>{children}</div>
    </>
  );

  if (embutida) {
    return (
      <div className="sticky bottom-0 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-3 shadow-[0_-2px_8px_rgba(0,0,0,0.05)] backdrop-blur pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {conteudo}
      </div>
    );
  }

  return (
    <>
      {/* Espaço reservado: o fim do formulário não fica escondido atrás da barra. */}
      <div aria-hidden className="h-16 md:h-12" />
      {/* --menu: largura do menu lateral no computador (vem do layout). */}
      <div
        data-barra-salvar
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 shadow-[0_-2px_8px_rgba(0,0,0,0.06)] backdrop-blur md:left-[var(--menu)]"
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-8">{conteudo}</div>
      </div>
    </>
  );
}
