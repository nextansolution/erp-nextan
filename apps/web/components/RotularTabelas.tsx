'use client';

import { useEffect } from 'react';

/**
 * Copia o texto do cabeçalho de cada coluna para as células (data-rotulo), para que as
 * tabelas "tabela-cartoes" mostrem o nome do campo quando viram cartões no celular.
 * Observa a página, então vale também para linhas que chegam depois (busca, paginação).
 */
export function RotularTabelas() {
  useEffect(() => {
    const rotular = () => {
      document.querySelectorAll<HTMLTableElement>('table.tabela-cartoes').forEach((t) => {
        const nomes = Array.from(t.querySelectorAll('thead th')).map((th) => th.textContent?.trim() ?? '');
        t.querySelectorAll('tbody tr').forEach((tr) =>
          Array.from(tr.children).forEach((td, i) => {
            const n = nomes[i];
            if (n && (td as HTMLElement).dataset.rotulo !== n) (td as HTMLElement).dataset.rotulo = n;
          }),
        );
      });
    };
    rotular();
    const obs = new MutationObserver(rotular);
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, []);
  return null;
}
