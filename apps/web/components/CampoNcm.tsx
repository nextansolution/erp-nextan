'use client';

import { Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { formatarNcm } from '@/lib/fiscal';

type Ncm = { codigo: string; descricao: string; completa: string };

/**
 * NCM com busca: digite o nome do produto (ex.: "notebook") ou o começo do código
 * e escolha na lista. Mostra a descrição oficial do código escolhido.
 */
export function CampoNcm({ valor, aoMudar, erro }: { valor: string; aoMudar: (codigo: string) => void; erro?: string }) {
  const [texto, setTexto] = useState(formatarNcm(valor));
  const [lista, setLista] = useState<Ncm[] | null>(null);
  const [descricao, setDescricao] = useState('');
  const [aberto, setAberto] = useState(false);
  const [aviso, setAviso] = useState('');
  const ultimo = useRef('');

  useEffect(() => {
    if (valor && valor !== texto.replace(/\D/g, '')) setTexto(formatarNcm(valor));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);

  // Descrição oficial do código já escolhido.
  useEffect(() => {
    if (!valor || valor.length !== 8) return setDescricao('');
    api(`/fiscal/ncm?busca=${valor}`)
      .then((r) => setDescricao(r.resultados.find((n: Ncm) => n.codigo === valor)?.completa ?? (r.fonte === 'indisponivel' ? '' : 'Código não encontrado na tabela NCM')))
      .catch(() => setDescricao(''));
  }, [valor]);

  useEffect(() => {
    const t = texto.trim();
    const digitos = t.replace(/\D/g, '');
    if (!aberto || t.length < 2 || (digitos.length === 8 && /^[\d.\s]+$/.test(t))) return setLista(null);
    const id = setTimeout(() => {
      ultimo.current = t;
      api(`/fiscal/ncm?busca=${encodeURIComponent(t)}`)
        .then((r) => {
          if (ultimo.current !== t) return;
          setLista(r.resultados);
          setAviso(r.fonte === 'indisponivel' ? 'A tabela NCM está fora do ar agora. Digite o código, se souber.' : '');
        })
        .catch(() => setLista([]));
    }, 300);
    return () => clearTimeout(id);
  }, [texto, aberto]);

  return (
    <div className="relative text-sm">
      <label className="block">
        <span className="mb-1 block font-medium text-slate-700">NCM</span>
        <span className="relative block">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            className={`w-full rounded-lg border bg-white py-2 pl-9 pr-3 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 ${erro ? 'border-red-400' : 'border-slate-300'}`}
            placeholder="Digite o nome do produto ou o código"
            value={texto}
            onFocus={() => setAberto(true)}
            onBlur={() => setTimeout(() => setAberto(false), 200)}
            onChange={(e) => {
              setTexto(e.target.value);
              const d = e.target.value.replace(/\D/g, '');
              if (/^[\d.\s]*$/.test(e.target.value)) aoMudar(d.length === 8 ? d : d ? d : '');
            }}
          />
        </span>
      </label>
      {erro && <span className="mt-1 block text-xs text-red-600">{erro}</span>}
      {!erro && descricao && <span className="mt-1 block text-xs text-slate-500">{descricao}</span>}
      {aviso && <span className="mt-1 block text-xs text-amber-700">{aviso}</span>}
      {aberto && lista && (
        <ul className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {lista.map((n) => (
            <li key={n.codigo}>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left hover:bg-marca-clara"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  aoMudar(n.codigo);
                  setTexto(formatarNcm(n.codigo));
                  setAberto(false);
                }}
              >
                <span className="font-medium">{formatarNcm(n.codigo)}</span> <span className="text-slate-600">{n.completa}</span>
              </button>
            </li>
          ))}
          {!lista.length && <li className="px-3 py-2 text-slate-500">Nada encontrado. Tente outra palavra (ex.: "cabo", "impressora").</li>}
        </ul>
      )}
    </div>
  );
}
