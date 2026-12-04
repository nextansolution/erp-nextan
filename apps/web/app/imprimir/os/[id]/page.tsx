'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Logo } from '@/components/Logo';
import { api, formatarDocumento, formatarMoeda, formatarTelefone } from '@/lib/api';
import { PRIORIDADE, STATUS_OS } from '@/lib/os';

const dataBr = (d?: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00' : d).toLocaleDateString('pt-BR') : '');

/** OS em uma folha A4, para imprimir ou salvar em PDF e colher a assinatura do cliente. */
export default function ImprimirOs() {
  const { id } = useParams<{ id: string }>();
  const [os, setOs] = useState<any>(null);
  const [empresa, setEmpresa] = useState<any>(null);

  useEffect(() => {
    Promise.all([api(`/ordens-servico/${id}`), api('/empresa')]).then(([o, e]) => {
      setOs(o);
      setEmpresa(e);
    });
  }, [id]);

  if (!os || !empresa) return <p className="p-8 text-sm text-slate-500">Carregando…</p>;

  return (
    <main className="mx-auto max-w-[210mm] bg-white p-8 text-sm text-slate-900 print:p-0">
      <style>{`@page { size: A4; margin: 14mm; } @media print { body { background: white; } }`}</style>
      <div className="mb-4 flex justify-end gap-2 print:hidden">
        <button onClick={() => window.print()} className="fundo-marca rounded-lg px-4 py-2 font-semibold text-white">
          Imprimir / salvar PDF
        </button>
      </div>

      <header className="flex items-start justify-between border-b-2 border-marca pb-4">
        <div>
          <Logo className="h-10" />
          <div className="mt-2 text-xs text-slate-600">
            {empresa.razaoSocial} · CNPJ {formatarDocumento(empresa.cnpj)}
            {empresa.telefone && ` · ${formatarTelefone(empresa.telefone)}`}
            {empresa.email && ` · ${empresa.email}`}
          </div>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-marca">OS {os.numero}</div>
          <div className="text-xs text-slate-600">Aberta em {dataBr(os.criadoEm)}</div>
          <div className="text-xs text-slate-600">
            {STATUS_OS[os.status].rotulo} · prioridade {PRIORIDADE[os.prioridade].toLowerCase()}
          </div>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-4 border-b py-4">
        <div>
          <div className="text-xs font-semibold uppercase text-slate-500">Cliente</div>
          <div className="font-medium">{os.cliente.nomeFantasia || os.cliente.nome}</div>
          <div className="text-xs text-slate-600">
            {formatarDocumento(os.cliente.documento)}
            {os.cliente.telefone && ` · ${formatarTelefone(os.cliente.telefone)}`}
          </div>
        </div>
        <div>
          <div className="text-xs font-semibold uppercase text-slate-500">Atendimento</div>
          <div>Técnico: {os.tecnico?.nome ?? '—'}</div>
          {os.previsao && <div>Previsão: {dataBr(os.previsao)}</div>}
          {os.concluidaEm && <div>Concluída em: {dataBr(os.concluidaEm)}</div>}
        </div>
      </section>

      <section className="border-b py-4">
        <div className="text-xs font-semibold uppercase text-slate-500">Solicitação</div>
        <p className="mt-1 whitespace-pre-wrap">{os.solicitacao}</p>
      </section>
      <section className="border-b py-4">
        <div className="text-xs font-semibold uppercase text-slate-500">Serviço realizado</div>
        <p className="mt-1 min-h-12 whitespace-pre-wrap">{os.solucao || ' '}</p>
      </section>

      {os.itens.length > 0 && (
        <section className="py-4">
          <table className="w-full">
            <thead className="text-left text-xs uppercase text-slate-500">
              <tr className="border-b">
                <th className="py-1">Descrição</th>
                <th className="py-1 text-right">Qtd.</th>
                <th className="py-1 text-right">Unitário</th>
                <th className="py-1 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {os.itens.map((i: any) => (
                <tr key={i.id} className="border-b border-slate-100">
                  <td className="py-1">{i.descricao}</td>
                  <td className="py-1 text-right">{Number(i.quantidade).toLocaleString('pt-BR')}</td>
                  <td className="py-1 text-right">{formatarMoeda(i.valorUnitario)}</td>
                  <td className="py-1 text-right">{formatarMoeda(Number(i.quantidade) * Number(i.valorUnitario))}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2 space-y-0.5 text-right">
            <div>Subtotal: {formatarMoeda(os.subtotal)}</div>
            {Number(os.desconto) > 0 && <div>Desconto: −{formatarMoeda(os.desconto)}</div>}
            <div className="text-base font-bold">Total: {formatarMoeda(os.total)}</div>
          </div>
        </section>
      )}

      <section className="mt-16 grid grid-cols-2 gap-12 text-center text-xs text-slate-600">
        <div className="border-t border-slate-400 pt-1">Técnico responsável</div>
        <div className="border-t border-slate-400 pt-1">Cliente: nome, assinatura e data</div>
      </section>
    </main>
  );
}
