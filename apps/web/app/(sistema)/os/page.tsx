'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BotaoLink, Cabecalho, Paginacao, Selo } from '@/components/ui';
import { api, formatarMoeda, lerSessao } from '@/lib/api';
import { PRIORIDADE, STATUS_OS } from '@/lib/os';

const ABAS = [
  { v: 'EM_ABERTO', r: 'Em aberto' },
  { v: 'CONCLUIDA', r: 'Concluídas (a faturar)' },
  { v: 'FATURADA', r: 'Faturadas' },
  { v: 'CANCELADA', r: 'Canceladas' },
  { v: '', r: 'Todas' },
];

export default function OrdensServico() {
  const pode = lerSessao()?.usuario.perfil !== 'LEITURA';
  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState('EM_ABERTO');
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ dados: any[]; total: number; porPagina: number }>({ dados: [], total: 0, porPagina: 50 });

  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams({ pagina: String(pagina), ...(busca ? { busca } : {}), ...(status ? { status } : {}) });
      api(`/ordens-servico?${q}`).then(setRes);
    }, 250);
    return () => clearTimeout(t);
  }, [busca, status, pagina]);

  return (
    <>
      <Cabecalho titulo="Ordens de serviço">{pode && <BotaoLink href="/os/novo">Nova OS</BotaoLink>}</Cabecalho>
      <div className="-mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-4 md:mx-0 md:px-0">
        {ABAS.map((a) => (
          <button
            key={a.v}
            onClick={() => {
              setStatus(a.v);
              setPagina(1);
            }}
            className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm ${status === a.v ? 'border-marca font-semibold text-marca' : 'border-transparent text-slate-500 hover:text-slate-900'}`}
          >
            {a.r}
          </button>
        ))}
      </div>
      <input
        placeholder="Buscar por número, cliente ou solicitação"
        value={busca}
        onChange={(e) => {
          setBusca(e.target.value);
          setPagina(1);
        }}
        className="mb-4 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-marca focus:ring-2 focus:ring-marca/20"
      />
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Nº</th>
              <th className="p-3">Cliente</th>
              <th className="p-3">Solicitação</th>
              <th className="p-3">Prioridade</th>
              <th className="p-3">Previsão</th>
              <th className="p-3 text-right">Total</th>
              <th className="p-3">Situação</th>
            </tr>
          </thead>
          <tbody>
            {res.dados.map((o) => (
              <tr key={o.id} className="border-t hover:bg-slate-50">
                <td className="p-3">
                  <Link href={`/os/${o.id}`} className="font-medium text-marca">
                    {o.numero}
                  </Link>
                </td>
                <td className="p-3">{o.cliente.nomeFantasia || o.cliente.nome}</td>
                <td className="max-w-sm truncate p-3">
                  <Link href={`/os/${o.id}`}>{o.solicitacao}</Link>
                </td>
                <td className={`p-3 ${o.prioridade === 'URGENTE' || o.prioridade === 'ALTA' ? 'font-medium text-red-700' : ''}`}>{PRIORIDADE[o.prioridade]}</td>
                <td className="p-3">{o.previsao ? new Date(o.previsao + 'T12:00').toLocaleDateString('pt-BR') : ''}</td>
                <td className="p-3 text-right">{formatarMoeda(o.total)}</td>
                <td className="p-3">
                  <Selo texto={STATUS_OS[o.status].rotulo} cor={STATUS_OS[o.status].cor} />
                </td>
              </tr>
            ))}
            {!res.dados.length && (
              <tr>
                <td colSpan={7} className="p-6 text-center text-slate-500">
                  Nenhuma ordem de serviço aqui.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Paginacao pagina={pagina} total={res.total} porPagina={res.porPagina} ir={setPagina} />
    </>
  );
}
