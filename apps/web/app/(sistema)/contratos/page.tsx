'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Aviso, BotaoLink, Cabecalho, Paginacao, Selecao, Selo } from '@/components/ui';
import { api, formatarMoeda } from '@/lib/api';
import { CLASSE_DESTAQUE, comSalvoNoTopo, useCadastroSalvo } from '@/lib/destaque';

const COR: Record<string, 'verde' | 'vermelho' | 'cinza'> = { ATIVO: 'verde', SUSPENSO: 'vermelho', ENCERRADO: 'cinza' };

export default function Contratos() {
  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState('ATIVO');
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ dados: any[]; total: number; porPagina: number }>({ dados: [], total: 0, porPagina: 20 });
  /** Contrato que acabou de ser salvo: aparece no topo, selecionado. */
  const salvo = useCadastroSalvo<any>((id) => `/contratos/${id}`);

  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams({ pagina: String(pagina), ...(busca ? { busca } : {}), ...(status ? { status } : {}) });
      api(`/contratos?${q}`).then(setRes);
    }, 250);
    return () => clearTimeout(t);
  }, [busca, status, pagina]);

  return (
    <>
      <Cabecalho titulo="Contratos">
        <BotaoLink href="/contratos/novo">Novo contrato</BotaoLink>
      </Cabecalho>
      <Aviso tipo="ok">{salvo ? `Contrato ${salvo.numero} salvo.` : ''}</Aviso>
      <div className="mb-4 grid gap-3 md:grid-cols-4">
        <input
          placeholder="Buscar por cliente ou descrição"
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setPagina(1);
          }}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm md:col-span-3"
        />
        <Selecao rotulo="" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Todos</option>
          <option value="ATIVO">Ativos</option>
          <option value="SUSPENSO">Suspensos</option>
          <option value="ENCERRADO">Encerrados</option>
        </Selecao>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Nº</th>
              <th className="p-3">Cliente</th>
              <th className="p-3">Descrição</th>
              <th className="p-3">Periodicidade</th>
              <th className="p-3 text-right">Valor</th>
              <th className="p-3">Situação</th>
            </tr>
          </thead>
          <tbody>
            {comSalvoNoTopo(res.dados, salvo, busca).map((c) => (
              <tr key={c.id} data-doc={c.id} className={`border-t ${c.id === salvo?.id ? CLASSE_DESTAQUE : 'hover:bg-slate-50'}`}>
                <td className="p-3">
                  <Link href={`/contratos/${c.id}`} className="font-medium text-marca">
                    {c.numero}
                  </Link>
                </td>
                <td className="p-3">{c.cliente.nomeFantasia || c.cliente.nome}</td>
                <td className="p-3">
                  <Link href={`/contratos/${c.id}`} className="text-marca">
                    {c.descricao}
                  </Link>
                </td>
                <td className="p-3">
                  {({ MENSAL: 'Mensal', BIMESTRAL: 'Bimestral', TRIMESTRAL: 'Trimestral', SEMESTRAL: 'Semestral', ANUAL: 'Anual' } as Record<string, string>)[c.periodicidade]}, dia {c.diaVencimento}
                </td>
                <td className="p-3 text-right">{formatarMoeda(c.valor)}</td>
                <td className="p-3">
                  <Selo texto={c.status} cor={COR[c.status]} />
                </td>
              </tr>
            ))}
            {!res.dados.length && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-slate-500">
                  Nenhum contrato encontrado.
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
