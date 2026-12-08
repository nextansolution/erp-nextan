import { ReactNode } from 'react';

/**
 * Barra com o botão Salvar que acompanha a rolagem: fica presa no rodapé da tela
 * enquanto o formulário está à vista, para ninguém precisar voltar lá em cima.
 * Regra do ERP: toda tela com formulário usa esta barra no fim do <form>.
 *
 * embutida: para formulários dentro de um cartão (sem esticar até a borda da tela).
 */
export function BarraSalvar({ children, resumo, embutida = false }: { children: ReactNode; resumo?: ReactNode; embutida?: boolean }) {
  return (
    <div
      className={`sticky bottom-0 z-20 flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white/95 py-3 shadow-[0_-2px_8px_rgba(0,0,0,0.05)] backdrop-blur pb-[max(0.75rem,env(safe-area-inset-bottom))] ${
        embutida ? 'rounded-lg border px-3' : '-mx-4 px-4 md:mx-0 md:rounded-xl md:border md:px-6'
      }`}
    >
      {resumo && <div className="mr-auto text-sm">{resumo}</div>}
      <div className={`flex flex-1 justify-end gap-2 ${resumo ? 'flex-none' : ''} [&>button]:flex-1 [&>button]:py-3 md:[&>button]:flex-none md:[&>button]:py-2`}>{children}</div>
    </div>
  );
}
