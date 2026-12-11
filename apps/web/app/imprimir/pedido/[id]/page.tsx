'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LogoEmpresa } from '@/components/LogoEmpresa';
import { PixImpresso } from '@/components/QrPix';
import { api, formatarDocumento, formatarMoeda, formatarTelefone } from '@/lib/api';
import { blocosImpressos } from '@/components/CampoTexto';

const dataBr = (d?: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00' : d).toLocaleDateString('pt-BR') : '');

/** Orçamento/pedido em uma folha A4, para imprimir ou salvar em PDF e mandar ao cliente. */
export default function ImprimirPedido() {
  const { id } = useParams<{ id: string }>();
  const [p, setP] = useState<any>(null);
  const [empresa, setEmpresa] = useState<any>(null);

  useEffect(() => {
    Promise.all([api(`/pedidos/${id}`), api('/empresa')]).then(([x, e]) => {
      setP(x);
      setEmpresa(e);
    });
  }, [id]);

  if (!p || !empresa) return <p className="p-8 text-sm text-slate-500">Carregando…</p>;
  const orcamento = p.status === 'ORCAMENTO';

  return (
    <main className="mx-auto max-w-[210mm] bg-white p-4 text-sm text-slate-900 sm:p-8 print:p-0">
      <style>{`@page { size: A4; margin: 14mm; } @media print { body { background: white; } }`}</style>
      <div className="mb-4 flex justify-end gap-2 print:hidden">
        <button onClick={() => window.print()} className="fundo-marca w-full rounded-lg px-4 py-3 font-semibold text-white sm:w-auto sm:py-2">
          Imprimir / salvar PDF
        </button>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-marca pb-4">
        <div>
          <LogoEmpresa empresa={empresa} className="h-10" />
          <div className="mt-2 text-xs text-slate-600">
            {empresa.razaoSocial} · CNPJ {formatarDocumento(empresa.cnpj)}
            {empresa.telefone && ` · ${formatarTelefone(empresa.telefone)}`}
            {empresa.email && ` · ${empresa.email}`}
          </div>
        </div>
        <div className="text-right">
          <div className="text-2xl font-bold text-marca">
            {orcamento ? 'Orçamento' : 'Pedido'} {p.numero}
          </div>
          <div className="text-xs text-slate-600">Emitido em {dataBr(p.criadoEm)}</div>
          {orcamento && p.validade && <div className="text-xs text-slate-600">Válido até {dataBr(p.validade)}</div>}
        </div>
      </header>

      <section className="grid gap-4 border-b py-4 sm:grid-cols-2">
        <div>
          <div className="text-xs font-semibold uppercase text-slate-500">Cliente</div>
          <div className="font-medium">{p.cliente.nomeFantasia || p.cliente.nome}</div>
          <div className="text-xs text-slate-600">
            {formatarDocumento(p.cliente.documento)}
            {p.cliente.telefone && ` · ${formatarTelefone(p.cliente.telefone)}`}
            {p.cliente.email && ` · ${p.cliente.email}`}
          </div>
        </div>
        <div>
          <div className="text-xs font-semibold uppercase text-slate-500">Condições</div>
          {p.vendedor && <div>Vendedor: {p.vendedor.nome}</div>}
          {p.condicaoPagamento && <div>Pagamento: {p.condicaoPagamento}</div>}
          {p.previsaoEntrega && <div>Entrega prevista: {dataBr(p.previsaoEntrega)}</div>}
        </div>
      </section>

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
            {p.itens.map((i: any) => (
              <tr key={i.id} className="border-b border-slate-100">
                <td className="py-1 pr-2">{i.descricao}</td>
                <td className="py-1 text-right">{Number(i.quantidade).toLocaleString('pt-BR')}</td>
                <td className="py-1 text-right">{formatarMoeda(i.valorUnitario)}</td>
                <td className="py-1 text-right">{formatarMoeda(Number(i.quantidade) * Number(i.valorUnitario))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 space-y-0.5 text-right">
          <div>Subtotal: {formatarMoeda(p.subtotal)}</div>
          {Number(p.desconto) > 0 && <div>Desconto: −{formatarMoeda(p.desconto)}</div>}
          {Number(p.frete) > 0 && <div>Frete: {formatarMoeda(p.frete)}</div>}
          <div className="text-base font-bold">Total: {formatarMoeda(p.total)}</div>
        </div>
      </section>

      {blocosImpressos(
        [
          ...(empresa.camposObservacao ?? [])
            .filter((c: any) => c.emPedido && c.imprimir)
            .map((c: any) => ({
              id: c.id,
              rotulo: c.rotulo,
              texto: p.observacoesExtras?.[c.id],
            })),
          { id: 'observacoes', rotulo: 'Observações', texto: p.observacoes },
        ],
        empresa.ordemCamposPedido,
      ).map((b) => (
        <section key={b.id} className="border-t py-3">
          <div className="text-xs font-semibold uppercase text-slate-500">{b.rotulo}</div>
          <p className="mt-1 whitespace-pre-wrap">{b.texto}</p>
        </section>
      ))}

      {p.status !== 'CANCELADO' && <PixImpresso meioPagamentoId={p.meioPagamentoId} total={Number(p.total)} txid={`PED${p.numero}`} />}

      {orcamento && (
        <section className="mt-16 grid grid-cols-1 text-center text-xs text-slate-600 sm:grid-cols-2 sm:gap-12">
          <div className="hidden sm:block" />
          <div className="border-t border-slate-400 pt-1">De acordo do cliente: nome, assinatura e data</div>
        </section>
      )}
    </main>
  );
}
