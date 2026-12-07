'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EVENTO_MENSAGENS } from '@/components/Conversa';
import { api } from '@/lib/api';

const INTERVALO_MS = 30_000;
type Item = { id: string; de: string; assunto: string; trecho: string; criadoEm: string; lancamentoId: string | null; pessoa: { id: string; nome: string; nomeFantasia: string | null } };

const nome = (i: Item) => i.pessoa.nomeFantasia || i.pessoa.nome;
const link = (i: Item) => `/pessoas/${i.pessoa.id}#mensagens`;

/**
 * Sino no topo com as respostas de clientes não lidas, pop-up dentro do ERP e
 * notificação na área de trabalho (se o navegador permitir).
 */
export function AvisosMensagens() {
  const router = useRouter();
  const [dados, setDados] = useState<{ total: number; itens: Item[] }>({ total: 0, itens: [] });
  const [aberto, setAberto] = useState(false);
  const [popups, setPopups] = useState<Item[]>([]);
  const [permissao, setPermissao] = useState<NotificationPermission | 'indisponivel'>('indisponivel');
  const vistos = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (typeof Notification !== 'undefined') setPermissao(Notification.permission);
  }, []);

  const verificar = useCallback(async () => {
    let r: { total: number; itens: Item[] };
    try {
      r = await api('/mensagens/nao-lidas');
    } catch {
      return;
    }
    setDados(r);
    // Na primeira consulta só memoriza; depois, o que for novo vira pop-up.
    if (vistos.current === null) {
      vistos.current = new Set(r.itens.map((i) => i.id));
      return;
    }
    const novos = r.itens.filter((i) => !vistos.current!.has(i.id));
    novos.forEach((i) => vistos.current!.add(i.id));
    if (!novos.length) return;
    setPopups((p) => [...novos, ...p].slice(0, 3));
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const i of novos) {
        const n = new Notification(`Resposta de ${nome(i)}`, { body: `${i.assunto}\n${i.trecho ?? ''}`.slice(0, 180), tag: i.id, icon: '/icone.png' });
        n.onclick = () => {
          window.focus();
          router.push(link(i));
          n.close();
        };
      }
    }
  }, [router]);

  useEffect(() => {
    verificar();
    const t = setInterval(verificar, INTERVALO_MS);
    const f = () => verificar();
    window.addEventListener(EVENTO_MENSAGENS, f);
    window.addEventListener('focus', f);
    return () => {
      clearInterval(t);
      window.removeEventListener(EVENTO_MENSAGENS, f);
      window.removeEventListener('focus', f);
    };
  }, [verificar]);

  // Pop-up some sozinho depois de 15 segundos.
  useEffect(() => {
    if (!popups.length) return;
    const t = setTimeout(() => setPopups((p) => p.slice(0, -1)), 15_000);
    return () => clearTimeout(t);
  }, [popups]);

  const pedirPermissao = () => Notification.requestPermission().then(setPermissao);

  return (
    <>
      <div className="relative">
        <button type="button" onClick={() => setAberto(!aberto)} className="relative rounded-full p-1.5 text-slate-500 hover:bg-slate-100 hover:text-marca" aria-label="Respostas de clientes" title="Respostas de clientes">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          {dados.total > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">{dados.total > 99 ? '99+' : dados.total}</span>
          )}
        </button>
        {aberto && (
          <>
            <div className="fixed inset-0 z-30" onClick={() => setAberto(false)} />
            <div className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
              <div className="border-b px-4 py-2 text-sm font-medium">Respostas de clientes</div>
              {!dados.itens.length && <p className="px-4 py-6 text-center text-sm text-slate-500">Nenhuma resposta nova.</p>}
              <ul className="max-h-96 overflow-y-auto">
                {dados.itens.map((i) => (
                  <li key={i.id} className="border-b last:border-0">
                    <Link href={link(i)} onClick={() => setAberto(false)} className="block px-4 py-3 text-sm hover:bg-slate-50">
                      <div className="font-medium">{nome(i)}</div>
                      <div className="truncate text-slate-700">{i.assunto}</div>
                      <div className="truncate text-xs text-slate-500">{i.trecho}</div>
                    </Link>
                  </li>
                ))}
              </ul>
              {permissao === 'default' && (
                <button type="button" onClick={pedirPermissao} className="w-full border-t bg-slate-50 px-4 py-2 text-left text-xs text-marca underline">
                  Avisar também na área de trabalho
                </button>
              )}
              {permissao === 'denied' && <p className="border-t bg-slate-50 px-4 py-2 text-xs text-slate-500">Avisos na área de trabalho bloqueados no navegador.</p>}
            </div>
          </>
        )}
      </div>

      {/* Pop-up dentro do ERP, no canto da tela. */}
      <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
        {popups.map((i) => (
          <div key={i.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="text-sm font-semibold text-marca">✉ Resposta de {nome(i)}</div>
              <button type="button" className="text-slate-400 hover:text-slate-700" onClick={() => setPopups((p) => p.filter((x) => x.id !== i.id))} aria-label="Fechar">
                ✕
              </button>
            </div>
            <div className="mt-1 truncate text-sm">{i.assunto}</div>
            <div className="line-clamp-2 text-xs text-slate-500">{i.trecho}</div>
            <Link href={link(i)} onClick={() => setPopups((p) => p.filter((x) => x.id !== i.id))} className="mt-2 inline-block text-xs font-semibold text-marca underline">
              Abrir conversa
            </Link>
          </div>
        ))}
      </div>
    </>
  );
}
