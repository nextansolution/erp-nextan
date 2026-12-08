/**
 * Depois de salvar uma OS ou um pedido, a tela volta para a lista com o documento
 * destacado. O formulário manda ?salvo=<id>&status=<status>&numero=<n> e a lista lê aqui.
 */
export function urlComDestaque(lista: string, doc: { id: string; status: string; numero: number | string }) {
  return `${lista}?${new URLSearchParams({ salvo: doc.id, status: doc.status, numero: String(doc.numero) })}`;
}

/** Lê o destaque da URL e limpa a URL (para não destacar de novo ao recarregar). */
export function lerDestaque(): { id: string; status: string; numero: string } | null {
  if (typeof window === 'undefined') return null;
  const q = new URLSearchParams(window.location.search);
  const id = q.get('salvo');
  if (!id) return null;
  window.history.replaceState(null, '', window.location.pathname);
  return { id, status: q.get('status') ?? '', numero: q.get('numero') ?? '' };
}

/** Rola a tela até o documento destacado, quando ele aparece na lista. */
export function rolarAte(id: string) {
  requestAnimationFrame(() => {
    const el = Array.from(document.querySelectorAll<HTMLElement>(`[data-doc="${id}"]`)).find((e) => e.offsetParent !== null);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
}

export const CLASSE_DESTAQUE = 'bg-marca-clara ring-2 ring-inset ring-marca';
