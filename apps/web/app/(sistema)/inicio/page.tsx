'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Cabecalho } from '@/components/ui';
import { useModulos } from '@/lib/modulos';
import { api, formatarMoeda } from '@/lib/api';

function Numero({ rotulo, valor, detalhe, href, cor = '' }: { rotulo: string; valor: string; detalhe?: string; href: string; cor?: string }) {
  return (
    <Link href={href} className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm hover:shadow active:bg-slate-50 md:p-5">
      <div className="text-sm text-slate-500">{rotulo}</div>
      <div className={`mt-1 text-lg font-bold md:text-2xl ${cor}`}>{valor}</div>
      {detalhe && <div className="mt-1 text-xs text-slate-500">{detalhe}</div>}
    </Link>
  );
}

export default function Inicio() {
  const [r, setR] = useState<any>(null);
  const [n, setN] = useState({ clientes: 0, os: 0, pedidos: 0 });
  const modulos = useModulos();

  useEffect(() => {
    api('/relatorios/resumo').then(setR);
    // OS e pedidos podem estar com o módulo desligado: aí a contagem fica 0 e o quadro some.
    const total = (url: string) => api(url).catch(() => ({ total: 0 }));
    Promise.all([total('/pessoas?papel=cliente&porPagina=1'), total('/ordens-servico?status=EM_ABERTO&porPagina=1'), total('/pedidos?status=APROVADO&porPagina=1')]).then(([c, o, p]) =>
      setN({ clientes: c.total, os: o.total, pedidos: p.total }),
    );
  }, []);

  const mesNome = r ? new Date(r.mes + '-15').toLocaleDateString('pt-BR', { month: 'long' }) : '';

  return (
    <>
      <Cabecalho titulo="Início" />
      {r && (
        <>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">A receber</h2>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Numero rotulo="Vencido" valor={formatarMoeda(r.receber.vencido)} detalhe={`${r.receber.qtdeVencidos} conta(s) · ${r.inadimplentes} cliente(s)`} href="/relatorios?aba=inadimplencia" cor={Number(r.receber.vencido) > 0 ? 'text-red-700' : ''} />
            <Numero rotulo="Vence em 7 dias" valor={formatarMoeda(r.receber.proximos7)} href="/cobrancas?filtro=SEMANA" />
            <Numero rotulo="Total em aberto" valor={formatarMoeda(r.receber.aberto)} href="/relatorios?aba=receber" />
            <Numero rotulo={`Recebido em ${mesNome}`} valor={formatarMoeda(r.receber.realizadoMes)} detalhe={`previsto ${formatarMoeda(r.receber.previstoMes)}`} href="/relatorios?aba=fluxo" cor="text-green-700" />
          </div>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">A pagar</h2>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Numero rotulo="Vencido" valor={formatarMoeda(r.pagar.vencido)} detalhe={`${r.pagar.qtdeVencidos} conta(s)`} href="/pagar" cor={Number(r.pagar.vencido) > 0 ? 'text-red-700' : ''} />
            <Numero rotulo="Vence em 7 dias" valor={formatarMoeda(r.pagar.proximos7)} href="/pagar" />
            <Numero rotulo="Total em aberto" valor={formatarMoeda(r.pagar.aberto)} href="/relatorios?aba=pagar" />
            <Numero rotulo={`Pago em ${mesNome}`} valor={formatarMoeda(r.pagar.realizadoMes)} detalhe={`previsto ${formatarMoeda(r.pagar.previstoMes)}`} href="/relatorios?aba=fluxo" />
          </div>
          <div className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:p-5">
            <div className="text-sm text-slate-500">Resultado de {mesNome} (recebido menos pago)</div>
            <div className={`mt-1 text-2xl font-bold md:text-3xl ${Number(r.resultadoMes) < 0 ? 'text-red-700' : 'text-marca-texto'}`}>{formatarMoeda(r.resultadoMes)}</div>
          </div>
        </>
      )}
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">Operação</h2>
      <div className="grid grid-cols-3 gap-3">
        <Numero rotulo="Clientes" valor={String(n.clientes)} href="/pessoas?papel=cliente" />
        {modulos.ligado('os') && <Numero rotulo="OS em aberto" valor={String(n.os)} href="/os" />}
        {modulos.ligado('pedidos') && <Numero rotulo="Pedidos a faturar" valor={String(n.pedidos)} href="/pedidos" />}
      </div>
    </>
  );
}
