'use client';

import { ImagePlus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, apiArquivo } from '@/lib/api';
import { Aviso, Botao } from './ui';

/** Endereço local da logo da empresa (ou null se ela não enviou). `versao` vem de GET /empresa (logoVersao). */
export function useLogoEmpresa(versao: number | null | undefined) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!versao) {
      setUrl(null);
      return;
    }
    let local: string | null = null;
    let vivo = true;
    apiArquivo(`/empresa/logo?v=${versao}`)
      .then((u) => {
        local = u;
        if (vivo) setUrl(u);
      })
      .catch(() => vivo && setUrl(null));
    return () => {
      vivo = false;
      if (local) URL.revokeObjectURL(local);
    };
  }, [versao]);
  return url;
}

/** Logo da empresa nos documentos (OS, pedido, NFS-e impressos). Sem logo, o nome da empresa no lugar. */
export function LogoEmpresa({ empresa, className = 'h-10' }: { empresa: { logoVersao?: number | null; nomeFantasia?: string | null; razaoSocial: string }; className?: string }) {
  const url = useLogoEmpresa(empresa.logoVersao);
  const nome = empresa.nomeFantasia || empresa.razaoSocial;
  // eslint-disable-next-line @next/next/no-img-element
  if (url) return <img src={url} alt={nome} className={`w-auto max-w-[60%] object-contain ${className}`} />;
  return <div className="text-xl font-bold text-marca">{nome}</div>;
}

/**
 * Converte a imagem escolhida (PNG, JPG, WebP, SVG…) em PNG de até 800x300, para o PDF e o e-mail.
 * Assim a pessoa pode mandar qualquer formato de imagem, e o arquivo fica leve.
 */
async function paraPng(arquivo: File): Promise<string> {
  const origem = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, falha) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => falha(new Error('Não consegui abrir essa imagem. Use um arquivo PNG ou JPG.'));
      i.src = origem;
    });
    const largura = img.naturalWidth || 800;
    const altura = img.naturalHeight || 300;
    const escala = Math.min(1, 800 / largura, 300 / altura);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(largura * escala));
    c.height = Math.max(1, Math.round(altura * escala));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(origem);
  }
}

/** Cartão de Dados da empresa: envia, troca ou tira a logo. Vale na hora, sem precisar do Salvar. */
export function EnviarLogo({ empresa, aoMudar, admin }: { empresa: any; aoMudar: (versao: number | null) => void; admin: boolean }) {
  const url = useLogoEmpresa(empresa.logoVersao);
  const entrada = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);

  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    setAviso(null);
    setOcupado(true);
    try {
      const png = await paraPng(arquivo);
      const r = await api('/empresa/logo', { metodo: 'PUT', corpo: { conteudoBase64: png } });
      aoMudar(r.logoVersao);
      setAviso({ tipo: 'ok', texto: 'Logo salva. Ela já sai no PDF e no e-mail da OS, nas impressões e no e-mail do boleto.' });
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
      if (entrada.current) entrada.current.value = '';
    }
  }

  async function tirar() {
    setAviso(null);
    setOcupado(true);
    try {
      await api('/empresa/logo', { metodo: 'DELETE' });
      aoMudar(null);
      setAviso({ tipo: 'ok', texto: 'Logo retirada. Os documentos mostram o nome da empresa no lugar.' });
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      <h2 className="font-medium">Logo da empresa</h2>
      <p className="mt-1 text-sm text-slate-600">Aparece no PDF e no e-mail da OS, na OS e no pedido impressos, na NFS-e impressa e no e-mail do boleto.</p>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <div className="flex h-20 w-56 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {url ? <img src={url} alt="Logo da empresa" className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-slate-400">Sem logo</span>}
        </div>
        {admin && (
          <div className="flex flex-wrap gap-2">
            <input ref={entrada} type="file" accept="image/*" className="hidden" onChange={(e) => escolher(e.target.files?.[0])} />
            <Botao type="button" variante="secundario" disabled={ocupado} onClick={() => entrada.current?.click()}>
              <ImagePlus className="mr-1 inline h-4 w-4" aria-hidden />
              {ocupado ? 'Enviando…' : url ? 'Trocar logo' : 'Enviar logo'}
            </Botao>
            {url && (
              <Botao type="button" variante="secundario" disabled={ocupado} onClick={tirar}>
                <Trash2 className="mr-1 inline h-4 w-4" aria-hidden /> Tirar
              </Botao>
            )}
          </div>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-500">Dica: use a logo com fundo transparente ou branco, na horizontal. Qualquer imagem serve; o ERP ajusta o tamanho.</p>
    </section>
  );
}
