'use client';

import { Camera, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, apiArquivo } from '@/lib/api';

type Anexo = { id: string; nome: string; tamanho: number; criadoEm: string };

/**
 * Reduz a foto no próprio aparelho antes de enviar: a foto do celular (3 a 8 MB)
 * vira um JPG de uns 300 KB, que sobe rápido no 4G e não enche o servidor.
 */
async function reduzir(arquivo: File): Promise<string> {
  try {
    const bmp = await createImageBitmap(arquivo);
    const escala = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * escala);
    c.height = Math.round(bmp.height * escala);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } catch {
    // Formato que o navegador não abre: manda como veio (a API recusa se não for imagem).
    return await new Promise((ok, erro) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = erro;
      r.readAsDataURL(arquivo);
    });
  }
}

/** Fotos da OS: tirar na hora (celular) ou escolher do aparelho, ver em tamanho grande e remover. */
export function FotosOs({ osId, anexos, podeAlterar, aoMudar }: { osId: string; anexos: Anexo[]; podeAlterar: boolean; aoMudar: () => void }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [aberta, setAberta] = useState<Anexo | null>(null);
  const [enviando, setEnviando] = useState(0);
  const [erro, setErro] = useState('');
  const [confirmar, setConfirmar] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let vivo = true;
    for (const a of anexos)
      if (!urls[a.id])
        apiArquivo(`/ordens-servico/${osId}/anexos/${a.id}`)
          .then((u) => vivo && setUrls((x) => ({ ...x, [a.id]: u })))
          .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, [anexos, osId]);

  async function enviar(lista: FileList | null) {
    if (!lista?.length) return;
    setErro('');
    const arquivos = Array.from(lista);
    setEnviando(arquivos.length);
    for (const f of arquivos) {
      try {
        await api(`/ordens-servico/${osId}/anexos`, { metodo: 'POST', corpo: { nome: f.name.replace(/\.[^.]+$/, '') + '.jpg', conteudoBase64: await reduzir(f) } });
      } catch (e: any) {
        setErro(`${f.name}: ${e.message}`);
      }
      setEnviando((n) => n - 1);
    }
    if (entrada.current) entrada.current.value = '';
    aoMudar();
  }

  async function remover(id: string) {
    setErro('');
    try {
      await api(`/ordens-servico/${osId}/anexos/${id}`, { metodo: 'DELETE' });
      setConfirmar(null);
      setAberta(null);
      aoMudar();
    } catch (e: any) {
      setErro(e.message);
    }
  }

  return (
    <div>
      {erro && <p className="mb-2 text-sm text-red-700">{erro}</p>}
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {anexos.map((a) => (
          <button key={a.id} type="button" onClick={() => setAberta(a)} className="aspect-square overflow-hidden rounded-lg border border-slate-200 bg-slate-100" title={a.nome}>
            {urls[a.id] ? <img src={urls[a.id]} alt={a.nome} className="h-full w-full object-cover" /> : <span className="text-xs text-slate-400">carregando…</span>}
          </button>
        ))}
        {podeAlterar && (
          <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed border-marca/40 text-center text-xs font-medium text-marca hover:bg-marca-clara">
            <Camera className="h-6 w-6" />
            {enviando ? `Enviando ${enviando}…` : 'Tirar ou escolher foto'}
            <input ref={entrada} type="file" accept="image/*" multiple className="hidden" disabled={!!enviando} onChange={(e) => enviar(e.target.files)} />
          </label>
        )}
      </div>
      {!anexos.length && !podeAlterar && <p className="text-sm text-slate-500">Nenhuma foto.</p>}

      {aberta && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3" onClick={() => setAberta(null)}>
          <div className="flex items-center justify-between gap-2 text-sm text-white" onClick={(e) => e.stopPropagation()}>
            <span className="truncate">{aberta.nome}</span>
            <div className="flex shrink-0 items-center gap-3">
              {podeAlterar &&
                (confirmar === aberta.id ? (
                  <>
                    <span>Remover esta foto?</span>
                    <button type="button" className="rounded bg-red-600 px-3 py-1" onClick={() => remover(aberta.id)}>
                      Sim, remover
                    </button>
                    <button type="button" className="underline" onClick={() => setConfirmar(null)}>
                      Não
                    </button>
                  </>
                ) : (
                  <button type="button" className="flex items-center gap-1" onClick={() => setConfirmar(aberta.id)}>
                    <Trash2 className="h-4 w-4" /> Remover
                  </button>
                ))}
              <button type="button" aria-label="Fechar" onClick={() => setAberta(null)}>
                <X className="h-6 w-6" />
              </button>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center pt-3">
            {urls[aberta.id] && <img src={urls[aberta.id]} alt={aberta.nome} className="max-h-full max-w-full object-contain" />}
          </div>
        </div>
      )}
    </div>
  );
}
