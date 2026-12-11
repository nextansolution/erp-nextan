'use client';

import Link from 'next/link';
import { isValidElement, useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, X, XCircle } from 'lucide-react';

export function Botao({ variante = 'primario', className = '', ...p }: ComponentProps<'button'> & { variante?: 'primario' | 'secundario' | 'perigo' }) {
  const cores = {
    primario: 'fundo-marca text-white shadow-sm hover:brightness-110',
    secundario: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50',
    perigo: 'bg-white text-red-700 border border-red-300 hover:bg-red-50',
  }[variante];
  return <button className={`rounded-lg px-4 py-2 text-sm font-semibold transition disabled:opacity-50 ${cores} ${className}`} {...p} />;
}

export function BotaoLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="fundo-marca rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-110">
      {children}
    </Link>
  );
}

export function Campo({ rotulo, erro, className = '', classeRotulo = '', ...p }: ComponentProps<'input'> & { rotulo: string; erro?: string; classeRotulo?: string }) {
  return (
    <label className={`block text-sm ${className}`}>
      <span className={`mb-1 block font-medium text-slate-700 ${classeRotulo}`}>{rotulo}</span>
      <input
        className={`w-full rounded-lg border bg-white px-3 py-2 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 ${erro ? 'border-red-400' : 'border-slate-300'}`}
        {...p}
      />
      {erro && <span className="mt-1 block text-xs text-red-600">{erro}</span>}
    </label>
  );
}

export function Selecao({ rotulo, children, className = '', classeRotulo = '', ...p }: ComponentProps<'select'> & { rotulo: string; classeRotulo?: string }) {
  return (
    <label className={`block text-sm ${className}`}>
      <span className={`mb-1 block font-medium text-slate-700 ${classeRotulo}`}>{rotulo}</span>
      <select className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20" {...p}>
        {children}
      </select>
    </label>
  );
}

export function Caixa({ marcado, onChange, rotulo }: { marcado: boolean; onChange: (v: boolean) => void; rotulo: string }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={marcado} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4 accent-marca" />
      {rotulo}
    </label>
  );
}

/** Texto de um conteúdo React, para saber quando a mensagem mudou. */
function textoDe(n: ReactNode): string {
  if (n === null || n === undefined || typeof n === 'boolean') return '';
  if (typeof n === 'string' || typeof n === 'number') return String(n);
  if (Array.isArray(n)) return n.map(textoDe).join('');
  if (isValidElement(n)) return textoDe((n.props as { children?: ReactNode }).children);
  return '';
}

/** Caixa no topo da tela onde os avisos flutuantes se empilham (criada uma vez). */
function caixaFlutuante() {
  let c = document.getElementById('avisos-flutuantes');
  if (!c) {
    c = document.createElement('div');
    c.id = 'avisos-flutuantes';
    c.setAttribute('aria-live', 'polite');
    c.className = 'pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-3';
    document.body.appendChild(c);
  }
  return c;
}

/**
 * Resultado de uma ação (salvou, deu erro, testou). Regra do ERP: flutua no topo da
 * tela, visível sem rolar, no PC e no celular. Sucesso some sozinho em 6 s; erro fica
 * até a pessoa fechar. `fixo` = aviso que faz parte da tela (situação permanente), no lugar.
 */
export function Aviso({ tipo = 'erro', children, fixo = false }: { tipo?: 'erro' | 'ok'; children: ReactNode; fixo?: boolean }) {
  const chave = textoDe(children);
  const [aberto, setAberto] = useState(true);
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);
  // Mensagem nova (mesmo que igual à anterior depois de fechada) aparece de novo.
  useEffect(() => {
    setAberto(true);
    if (fixo || tipo === 'erro' || !chave) return;
    const t = setTimeout(() => setAberto(false), 6000);
    return () => clearTimeout(t);
  }, [chave, tipo, fixo]);

  if (!children) return null;
  const cor = tipo === 'erro' ? 'bg-red-50 text-red-800 border-red-200' : 'bg-green-50 text-green-800 border-green-200';
  if (fixo) return <div className={`rounded-lg border px-4 py-3 text-sm ${cor}`}>{children}</div>;
  if (!aberto || !montado) return null;
  const Icone = tipo === 'erro' ? XCircle : CheckCircle2;
  return createPortal(
    <div role={tipo === 'erro' ? 'alert' : 'status'} className={`pointer-events-auto flex w-full max-w-lg items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg ${cor}`}>
      <Icone className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 break-words">{children}</div>
      <button type="button" onClick={() => setAberto(false)} aria-label="Fechar aviso" className="-m-1 shrink-0 rounded p-1 opacity-70 hover:opacity-100">
        <X className="h-4 w-4" />
      </button>
    </div>,
    caixaFlutuante(),
  );
}

export function Cabecalho({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold tracking-tight text-marca-texto">{titulo}</h1>
      <div className="flex gap-2">{children}</div>
    </div>
  );
}

export function Paginacao({ pagina, total, porPagina, ir }: { pagina: number; total: number; porPagina: number; ir: (p: number) => void }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
      <span>{total} registro(s)</span>
      <div className="flex items-center gap-2">
        <Botao variante="secundario" disabled={pagina <= 1} onClick={() => ir(pagina - 1)}>
          Anterior
        </Botao>
        <span>
          {pagina} de {paginas}
        </span>
        <Botao variante="secundario" disabled={pagina >= paginas} onClick={() => ir(pagina + 1)}>
          Próxima
        </Botao>
      </div>
    </div>
  );
}

export type CorSelo = 'verde' | 'vermelho' | 'cinza' | 'azul' | 'celeste' | 'amarelo' | 'turquesa';
export function Selo({ texto, cor = 'cinza' }: { texto: string; cor?: CorSelo }) {
  const c = {
    verde: 'bg-green-100 text-green-800',
    vermelho: 'bg-red-100 text-red-800',
    cinza: 'bg-slate-100 text-slate-700',
    azul: 'bg-marca-clara text-marca',
    celeste: 'bg-sky-100 text-sky-800',
    amarelo: 'bg-amber-100 text-amber-800',
    turquesa: 'bg-teal-600 text-white',
  }[cor];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${c}`}>{texto}</span>;
}
