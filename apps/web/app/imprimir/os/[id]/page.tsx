'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LogoEmpresa } from '@/components/LogoEmpresa';
import { PixImpresso } from '@/components/QrPix';
import { api, formatarDocumento, formatarMoeda, formatarTelefone } from '@/lib/api';
import { blocosImpressos } from '@/components/CampoTexto';
import { garantiaAte, PRIORIDADE, STATUS_OS } from '@/lib/os';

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
  const informatica = empresa.segmento === 'INFORMATICA';
  const fimGarantia = garantiaAte(os.garantiaDias, os.concluidaEm ?? os.previsao);
  const grupos = [
    {
      titulo: 'Serviços',
      itens: os.itens.filter((i: any) => i.tipo !== 'PRODUTO'),
      total: os.totalServicos,
    },
    {
      titulo: 'Produtos e peças',
      itens: os.itens.filter((i: any) => i.tipo === 'PRODUTO'),
      total: os.totalProdutos,
    },
  ].filter((g) => g.itens.length);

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
          <LogoEmpresa empresa={empresa} className="h-10" />
          <div className="mt-2 text-xs text-slate-600">
            {empresa.razaoSocial} · CNPJ {formatarDocumento(empresa.cnpj)}
            {empresa.telefone && ` · ${formatarTelefone(empresa.telefone)}`}
            {empresa.email && ` · ${empresa.email}`}
          </div>
        </div>
        <div className="text-right">
          <div className="whitespace-nowrap text-2xl font-bold text-marca">
            {os.orcamento ? 'Orçamento' : 'OS'} {os.numero}
          </div>
          <div className="text-xs text-slate-600">
            {os.orcamento ? 'Data' : 'Data da OS'}: {dataBr(os.dataAbertura)}
          </div>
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
          {os.previsao && <div>Entrega: {dataBr(os.previsao)}</div>}
          {os.concluidaEm && <div>Concluída em: {dataBr(os.concluidaEm)}</div>}
        </div>
      </section>

      {blocosImpressos(
        [
          { id: 'equipamento', rotulo: 'Equipamentos', texto: os.equipamento },
          {
            id: 'solicitacao',
            rotulo: informatica ? 'Problema relatado' : 'Solicitação',
            texto: os.solicitacao,
            sempre: true,
          },
          {
            id: 'solucao',
            rotulo: informatica ? 'Laudo técnico' : 'Serviço realizado',
            texto: os.solucao,
            sempre: true,
          },
          ...(empresa.camposObservacao ?? [])
            .filter((c: any) => c.emOs && c.imprimir)
            .map((c: any) => ({
              id: c.id,
              rotulo: c.rotulo,
              texto: os.observacoesExtras?.[c.id],
            })),
        ],
        empresa.ordemCamposOs,
      ).map((b) => (
        <section key={b.id} className="border-b py-4">
          <div className="text-xs font-semibold uppercase text-slate-500">{b.rotulo}</div>
          <p className="mt-1 min-h-6 whitespace-pre-wrap">{b.texto || ' '}</p>
        </section>
      ))}

      {grupos.length > 0 && (
        <section className="py-4">
          {grupos.map((g) => (
            <table key={g.titulo} className="mb-3 w-full table-fixed">
              <thead className="text-left text-xs uppercase text-slate-500">
                <tr className="border-b">
                  <th className="py-1">{g.titulo}</th>
                  <th className="w-16 py-1 text-right">Qtd.</th>
                  <th className="w-28 py-1 text-right">Unitário</th>
                  <th className="w-28 py-1 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {g.itens.map((i: any) => (
                  <tr key={i.id} className="border-b border-slate-100">
                    <td className="py-1">{i.descricao}</td>
                    <td className="py-1 text-right">{Number(i.quantidade).toLocaleString('pt-BR')}</td>
                    <td className="py-1 text-right">{formatarMoeda(i.valorUnitario)}</td>
                    <td className="py-1 text-right">{formatarMoeda(Number(i.quantidade) * Number(i.valorUnitario))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
          <div className="mt-2 space-y-0.5 text-right">
            {grupos.map((g) => (
              <div key={g.titulo}>
                {g.titulo}: {formatarMoeda(g.total)}
              </div>
            ))}
            {Number(os.desconto) > 0 && <div>Desconto: −{formatarMoeda(os.desconto)}</div>}
            <div className="text-base font-bold">Total: {formatarMoeda(os.total)}</div>
          </div>
        </section>
      )}

      {(os.condicaoPagamento || os.garantiaDias != null) && (
        <section className="grid grid-cols-2 gap-4 border-t py-4">
          {os.condicaoPagamento && (
            <div>
              <div className="text-xs font-semibold uppercase text-slate-500">Condição de pagamento</div>
              <div>{os.condicaoPagamento}</div>
            </div>
          )}
          {os.garantiaDias != null && (
            <div>
              <div className="text-xs font-semibold uppercase text-slate-500">Garantia</div>
              <div>
                {os.garantiaDias} dias
                {fimGarantia ? ` (até ${fimGarantia})` : ', a contar da entrega'}
              </div>
            </div>
          )}
        </section>
      )}

      {os.status !== 'CANCELADA' && <PixImpresso meioPagamentoId={os.meioPagamentoId} total={Number(os.total)} txid={`OS${os.numero}`} />}

      <section className="mt-16 grid grid-cols-2 gap-12 text-center text-xs text-slate-600">
        <div className="border-t border-slate-400 pt-1">Técnico responsável</div>
        <div className="border-t border-slate-400 pt-1">Cliente: nome, assinatura e data</div>
      </section>
    </main>
  );
}
