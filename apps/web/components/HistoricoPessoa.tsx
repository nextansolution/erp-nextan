'use client';

import Link from 'next/link';
import { ReactNode, useEffect, useState } from 'react';
import { Selo } from '@/components/ui';
import { api, formatarMoeda } from '@/lib/api';

const dataBr = (d?: string | null) => (d ? new Date(d.slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR') : '');
const PERIODO: Record<string, string> = { MENSAL: 'mês', BIMESTRAL: 'bimestre', TRIMESTRAL: 'trimestre', SEMESTRAL: 'semestre', ANUAL: 'ano' };
const corStatus = (s: string) =>
  ['ATIVO', 'PAGO', 'CONCLUIDA', 'FATURADA', 'FATURADO', 'APROVADO'].includes(s) ? 'verde' : ['SUSPENSO', 'CANCELADA', 'CANCELADO'].includes(s) ? 'vermelho' : 'cinza';
const rotulo = (s: string) => s.replace('_', ' ').toLowerCase();

function Bloco({ titulo, acao, children }: { titulo: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{titulo}</h3>
        {acao}
      </div>
      {children}
    </section>
  );
}

/**
 * Histórico do cliente/fornecedor: alerta de atraso, serviços contratados,
 * financeiro, OS e pedidos. Usado no painel da lista e na ficha do cadastro.
 */
export function HistoricoPessoa({ id, aoCarregar }: { id: string; aoCarregar?: (resumo: any) => void }) {
  const [r, setR] = useState<any>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    setR(null);
    api(`/pessoas/${id}/resumo`)
      .then((x) => {
        setR(x);
        aoCarregar?.(x);
      })
      .catch((e) => setErro(e.message));
  }, [id]);

  if (erro) return <p className="text-sm text-red-700">{erro}</p>;
  if (!r) return <p className="text-sm text-slate-500">Carregando histórico…</p>;

  const deve = Number(r.receber.vencido) > 0;
  const devemos = Number(r.pagar.vencido) > 0;
  const ativos = r.contratos.filter((c: any) => c.status !== 'ENCERRADO');
  const encerrados = r.contratos.length - ativos.length;
  const temPagar = Number(r.pagar.aberto) > 0 || Number(r.pagar.pago) > 0;

  return (
    <div className="space-y-4">
      {deve ? (
        <Link href={`/cobrancas?pessoaId=${id}`} className="block rounded-xl border-2 border-red-300 bg-red-50 p-4 text-red-800">
          <div className="text-sm font-semibold">Cliente em atraso</div>
          <div className="text-2xl font-bold">{formatarMoeda(r.receber.vencido)}</div>
          <div className="text-sm">
            {r.receber.qtdeVencidos} conta(s) vencida(s) desde {dataBr(r.receber.vencidoDesde)}. <span className="underline">Ver na cobrança</span>
          </div>
        </Link>
      ) : (
        <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">Nenhuma conta em atraso.</div>
      )}
      {devemos && (
        <Link href={`/pagar?pessoaId=${id}`} className="block rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Temos <strong>{formatarMoeda(r.pagar.vencido)}</strong> vencido(s) a pagar para este fornecedor. <span className="underline">Ver contas a pagar</span>
        </Link>
      )}

      <Bloco
        titulo="Serviços contratados"
        acao={
          <Link href="/contratos/novo" className="text-xs text-marca underline">
            Novo contrato
          </Link>
        }
      >
        {!ativos.length && <p className="text-sm text-slate-500">Nenhum contrato ativo.</p>}
        <div className="space-y-3">
          {ativos.map((c: any) => (
            <Link key={c.id} href={`/contratos/${c.id}`} className={`block rounded-lg border p-3 hover:border-marca ${c.status === 'ATIVO' ? 'border-marca/30 bg-marca-clara/40' : 'border-red-200 bg-red-50'}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="font-medium text-slate-900">
                  Contrato {c.numero}
                  {c.descricao ? ` · ${c.descricao}` : ''}
                </div>
                <Selo texto={rotulo(c.status)} cor={corStatus(c.status)} />
              </div>
              <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
                {c.itens.map((i: any, k: number) => (
                  <li key={k} className="flex justify-between gap-2">
                    <span>
                      {Number(i.quantidade) !== 1 && `${Number(i.quantidade).toLocaleString('pt-BR')}× `}
                      {i.descricao}
                    </span>
                    <span className="shrink-0">{formatarMoeda(i.valor)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-2 text-sm">
                <strong>{formatarMoeda(c.valor)}</strong> por {PERIODO[c.periodicidade] ?? 'período'} · vence dia {c.diaVencimento}
              </div>
              <div className="text-xs text-slate-500">
                desde {dataBr(c.dataInicio)}
                {c.dataFim && ` · até ${dataBr(c.dataFim)}`}
                {c.indiceReajuste !== 'NENHUM' && c.proximoReajuste && ` · reajuste (${c.indiceReajuste === 'IGPM' ? 'IGP-M' : c.indiceReajuste}) em ${dataBr(c.proximoReajuste)}`}
              </div>
            </Link>
          ))}
        </div>
        {encerrados > 0 && <p className="mt-2 text-xs text-slate-500">{encerrados} contrato(s) encerrado(s).</p>}
      </Bloco>

      <Bloco titulo="Financeiro">
        <div className="grid grid-cols-2 gap-3 text-sm">
          <Link href={`/receber?pessoaId=${id}`} className="rounded-lg bg-slate-50 p-3 hover:bg-marca-clara">
            <div className="text-slate-500">A receber em aberto</div>
            <div className="font-semibold">{formatarMoeda(r.receber.aberto)}</div>
          </Link>
          <div className="rounded-lg bg-slate-50 p-3">
            <div className="text-slate-500">Já recebido</div>
            <div className="font-semibold text-green-700">{formatarMoeda(r.receber.pago)}</div>
          </div>
          {temPagar && (
            <>
              <Link href={`/pagar?pessoaId=${id}`} className="rounded-lg bg-slate-50 p-3 hover:bg-marca-clara">
                <div className="text-slate-500">A pagar em aberto</div>
                <div className="font-semibold">{formatarMoeda(r.pagar.aberto)}</div>
              </Link>
              <div className="rounded-lg bg-slate-50 p-3">
                <div className="text-slate-500">Já pago</div>
                <div className="font-semibold">{formatarMoeda(r.pagar.pago)}</div>
              </div>
            </>
          )}
        </div>
        {!!r.lancamentos.length && (
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {r.lancamentos.map((l: any) => (
              <li key={l.id} className="flex items-start justify-between gap-2 py-2">
                <div className="min-w-0">
                  <div className="truncate">
                    {l.tipo === 'PAGAR' && <span className="text-slate-500">Pagar · </span>}
                    {l.descricao}
                  </div>
                  <div className={`text-xs ${l.vencido ? 'font-medium text-red-700' : 'text-slate-500'}`}>
                    {l.status === 'PAGO' ? `pago em ${dataBr(l.pagoEm)}` : `${l.vencido ? 'venceu' : 'vence'} ${dataBr(l.vencimento)}`}
                  </div>
                </div>
                <span className={`shrink-0 ${l.status === 'PAGO' ? 'text-green-700' : l.vencido ? 'font-semibold text-red-700' : ''}`}>{formatarMoeda(l.valor)}</span>
              </li>
            ))}
          </ul>
        )}
      </Bloco>

      <Bloco
        titulo={`Ordens de serviço (${r.totais.os})`}
        acao={
          <Link href="/os/novo" className="text-xs text-marca underline">
            Nova OS
          </Link>
        }
      >
        {!r.os.length && <p className="text-sm text-slate-500">Nenhuma OS.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {r.os.map((o: any) => (
            <li key={o.id}>
              <Link href={`/os/${o.id}`} className="flex items-center justify-between gap-2 py-2 hover:text-marca">
                <span>
                  OS {o.numero} <span className="text-xs text-slate-500">· {dataBr(o.criadoEm)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Selo texto={rotulo(o.status)} cor={corStatus(o.status)} />
                  {formatarMoeda(o.total)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Bloco>

      <Bloco
        titulo={`Pedidos de venda (${r.totais.pedidos})`}
        acao={
          <Link href="/pedidos/novo" className="text-xs text-marca underline">
            Novo pedido
          </Link>
        }
      >
        {!r.pedidos.length && <p className="text-sm text-slate-500">Nenhum pedido.</p>}
        <ul className="divide-y divide-slate-100 text-sm">
          {r.pedidos.map((p: any) => (
            <li key={p.id}>
              <Link href={`/pedidos/${p.id}`} className="flex items-center justify-between gap-2 py-2 hover:text-marca">
                <span>
                  Pedido {p.numero} <span className="text-xs text-slate-500">· {dataBr(p.criadoEm)}</span>
                </span>
                <span className="flex items-center gap-2">
                  <Selo texto={rotulo(p.status)} cor={corStatus(p.status)} />
                  {formatarMoeda(p.total)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Bloco>
    </div>
  );
}
