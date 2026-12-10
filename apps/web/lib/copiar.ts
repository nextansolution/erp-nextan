/**
 * Copia um texto para a área de transferência. Usa a forma moderna do navegador e,
 * se ela não existir ou for bloqueada (endereço sem https, permissão negada),
 * cai no jeito antigo (texto escondido + "copiar"). Devolve se deu certo, para a
 * tela mostrar o aviso flutuante "Copiado" ou pedir para copiar à mão.
 */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // tenta o jeito antigo abaixo
  }
  try {
    const area = document.createElement('textarea');
    area.value = texto;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, texto.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export const NAO_COPIOU = 'O navegador não deixou copiar. Selecione o texto e use Ctrl+C (no celular, toque e segure).';
