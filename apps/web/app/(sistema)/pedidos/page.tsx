'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Aviso, BotaoLink, Cabecalho, Paginacao, Selo } from '@/components/ui';
import { api, formatarMoeda, lerSessao } from '@/lib/api';
import { STATUS_PEDIDO } from '@/lib/os';
import { CLASSE_DESTAQUE, lerDestaque, rolarAte } from '@/lib/destaque';

const ABAS = [
  { v: 'ORCAMENTO', r: 'Orçamentos' },
  { v: 'APROVADO', r: 'Aprovados (a faturar)' },
  { v: 'FATURADO', r: 'Faturados' },
  { v: 'CANCELADO', r: 'Cancelados' },
  { v: '', r: 'Todos' },
];
const dataBr = (d?: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00' : d).toLocaleDateString('pt-BR') : '');

export default function Pedidos() {
  const pode = lerSessao()?.usuario.perfil !== 'LEITURA';
  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState('ORCAMENTO');
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ dados: any[]; total: number; porPagina: number }>({ dados: [], total: 0, porPagina: 50 });
  /** Pedido que acabou de ser salvo: a lista abre na aba dele, com ele destacado. */
  const [destaque, setDestaque] = useState<{ id: string; numero: string } | null>(null);

  useEffect(() => {
    const d = lerDestaque();
    if (!d) return;
    setDestaque(d);
    setStatus(ABAS.some((a) => a.v === d.status) ? d.status : '');
  }, []);
  useEffect(() => {
    if (destaque && res.dados.some((p) => p.id === destaque.id)) rolarAte(destaque.id);
  }, [res, destaque]);

  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams({ pagina: String(pagina), ...(busca ? { busca } : {}), ...(status ? { status } : {}) });
      api(`/pedidos?${q}`).then(setRes);
    }, 250);
    return () => clearTimeout(t);
  }, [busca, status, pagina]);

  return (
    <>
      <Cabecalho titulo="Pedidos de venda">{pode && <BotaoLink href="/pedidos/novo">Novo orçamento</BotaoLink>}</Cabecalho>
      {/* No celular as abas rolam de lado em vez de quebrar em várias linhas. */}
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
        type="search"
        placeholder="Buscar por número ou cliente"
        value={busca}
        onChange={(e) => {
          setBusca(e.target.value);
          setPagina(1);
        }}
        className="mb-4 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 md:text-sm"
      />

      {destaque && (
        <div className="mb-4">
          <Aviso tipo="ok">Pedido {destaque.numero} salvo.</Aviso>
        </div>
      )}

      {/* Celular: cartões. */}
      <ul className="space-y-2 md:hidden">
        {res.dados.map((p) => (
          <li key={p.id}>
            <Link
              href={`/pedidos/${p.id}`}
              data-doc={p.id}
              className={`block rounded-xl border border-slate-200 p-4 shadow-sm active:bg-slate-50 ${destaque?.id === p.id ? CLASSE_DESTAQUE : 'bg-white'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-marca">Pedido {p.numero}</span>
                <Selo texto={STATUS_PEDIDO[p.status].rotulo} cor={STATUS_PEDIDO[p.status].cor} />
              </div>
              <div className="mt-1 truncate text-sm">{p.cliente.nomeFantasia || p.cliente.nome}</div>
              <div className="mt-2 flex items-center justify-between text-sm">
                <span className="text-slate-500">{dataBr(p.criadoEm)}</span>
                <span className="font-semibold">{formatarMoeda(p.total)}</span>
              </div>
            </Link>
          </li>
        ))}
        {!res.dados.length && <li className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Nenhum pedido aqui.</li>}
      </ul>

      {/* Computador: tabela. */}
      <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Nº</th>
              <th className="p-3">Cliente</th>
              <th className="p-3">Criado em</th>
              <th className="p-3">Validade</th>
              <th className="p-3">Entrega</th>
              <th className="p-3 text-right">Total</th>
              <th className="p-3">Situação</th>
            </tr>
          </thead>
          <tbody>
            {res.dados.map((p) => (
              <tr key={p.id} data-doc={p.id} className={`border-t ${destaque?.id === p.id ? CLASSE_DESTAQUE : 'hover:bg-slate-50'}`}>
                <td className="p-3">
                  <Link href={`/pedidos/${p.id}`} className="font-medium text-marca">
                    {p.numero}
                  </Link>
                </td>
                <td className="p-3">
                  <Link href={`/pedidos/${p.id}`}>{p.cliente.nomeFantasia || p.cliente.nome}</Link>
                </td>
                <td className="p-3">{dataBr(p.criadoEm)}</td>
                <td className="p-3">{dataBr(p.validade)}</td>
                <td className="p-3">{dataBr(p.previsaoEntrega)}</td>
                <td className="p-3 text-right">{formatarMoeda(p.total)}</td>
                <td className="p-3">
                  <Selo texto={STATUS_PEDIDO[p.status].rotulo} cor={STATUS_PEDIDO[p.status].cor} />
                </td>
              </tr>
            ))}
            {!res.dados.length && (
              <tr>
                <td colSpan={7} className="p-6 text-center text-slate-500">
                  Nenhum pedido aqui.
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
