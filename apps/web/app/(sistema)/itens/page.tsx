'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Aviso, BotaoLink, Cabecalho, Paginacao, Selecao, Selo } from '@/components/ui';
import { api, formatarMoeda } from '@/lib/api';
import { CLASSE_DESTAQUE, comSalvoNoTopo, useCadastroSalvo } from '@/lib/destaque';

export default function Itens() {
  const [busca, setBusca] = useState('');
  const [tipo, setTipo] = useState('');
  const [inativos, setInativos] = useState(false);
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ dados: any[]; total: number; porPagina: number }>({ dados: [], total: 0, porPagina: 20 });
  /** Item que acabou de ser salvo: aparece no topo, selecionado. */
  const salvo = useCadastroSalvo<any>((id) => `/itens/${id}`);

  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams({ pagina: String(pagina), incluirInativos: String(inativos), ...(busca ? { busca } : {}), ...(tipo ? { tipo } : {}) });
      api(`/itens?${q}`).then(setRes);
    }, 250);
    return () => clearTimeout(t);
  }, [busca, tipo, inativos, pagina]);

  return (
    <>
      <Cabecalho titulo="Produtos e serviços">
        <BotaoLink href="/itens/novo">Novo item</BotaoLink>
      </Cabecalho>
      <Aviso tipo="ok">{salvo ? `"${salvo.descricao}" salvo.` : ''}</Aviso>
      <div className="mb-4 grid gap-3 md:grid-cols-4">
        <input
          placeholder="Buscar por código ou descrição"
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setPagina(1);
          }}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm md:col-span-2"
        />
        <Selecao rotulo="" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <option value="">Todos os tipos</option>
          <option value="SERVICO">Serviços</option>
          <option value="PRODUTO">Produtos</option>
        </Selecao>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={inativos} onChange={(e) => setInativos(e.target.checked)} /> Mostrar inativos
        </label>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Código</th>
              <th className="p-3">Descrição</th>
              <th className="p-3">Tipo</th>
              <th className="p-3 text-right">Preço</th>
            </tr>
          </thead>
          <tbody>
            {comSalvoNoTopo(res.dados, salvo, busca).map((i) => (
              <tr key={i.id} data-doc={i.id} className={`border-t ${i.id === salvo?.id ? CLASSE_DESTAQUE : 'hover:bg-slate-50'}`}>
                <td className="p-3">{i.codigo}</td>
                <td className="p-3">
                  <Link href={`/itens/${i.id}`} className="font-medium text-marca">
                    {i.descricao}
                  </Link>{' '}
                  {!i.ativo && <Selo texto="Inativo" />}
                </td>
                <td className="p-3">
                  <Selo texto={i.tipo === 'SERVICO' ? 'Serviço' : 'Produto'} cor={i.tipo === 'SERVICO' ? 'azul' : 'cinza'} />
                </td>
                <td className="p-3 text-right">
                  {formatarMoeda(i.preco)}/{i.unidade}
                </td>
              </tr>
            ))}
            {!res.dados.length && (
              <tr>
                <td colSpan={4} className="p-6 text-center text-slate-500">
                  Nenhum item encontrado.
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
