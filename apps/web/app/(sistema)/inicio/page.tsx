'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Cabecalho } from '@/components/ui';
import { api } from '@/lib/api';

export default function Inicio() {
  const [n, setN] = useState({ clientes: 0, fornecedores: 0, itens: 0 });

  useEffect(() => {
    Promise.all([
      api('/pessoas?papel=cliente&porPagina=1'),
      api('/pessoas?papel=fornecedor&porPagina=1'),
      api('/itens?porPagina=1'),
    ]).then(([c, f, i]) => setN({ clientes: c.total, fornecedores: f.total, itens: i.total }));
  }, []);

  const cartoes = [
    { rotulo: 'Clientes', valor: n.clientes, href: '/pessoas?papel=cliente' },
    { rotulo: 'Fornecedores', valor: n.fornecedores, href: '/pessoas?papel=fornecedor' },
    { rotulo: 'Produtos e serviços ativos', valor: n.itens, href: '/itens' },
  ];

  return (
    <>
      <Cabecalho titulo="Início" />
      <div className="grid gap-4 sm:grid-cols-3">
        {cartoes.map((c) => (
          <Link key={c.rotulo} href={c.href} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:shadow">
            <div className="text-sm text-slate-500">{c.rotulo}</div>
            <div className="mt-1 text-3xl font-semibold">{c.valor}</div>
          </Link>
        ))}
      </div>
      <p className="mt-8 text-sm text-slate-500">
        Painel financeiro (receita do mês, a receber, a pagar e inadimplência) chega com as próximas fases.
      </p>
    </>
  );
}
