'use client';

import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';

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

export function Aviso({ tipo = 'erro', children }: { tipo?: 'erro' | 'ok'; children: ReactNode }) {
  if (!children) return null;
  const cor = tipo === 'erro' ? 'bg-red-50 text-red-800 border-red-200' : 'bg-green-50 text-green-800 border-green-200';
  return <div className={`rounded-lg border px-4 py-3 text-sm ${cor}`}>{children}</div>;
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

export function Selo({ texto, cor = 'cinza' }: { texto: string; cor?: 'verde' | 'vermelho' | 'cinza' | 'azul' }) {
  const c = { verde: 'bg-green-100 text-green-800', vermelho: 'bg-red-100 text-red-800', cinza: 'bg-slate-100 text-slate-700', azul: 'bg-marca-clara text-marca' }[cor];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${c}`}>{texto}</span>;
}
