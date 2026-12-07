'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { BotaoLink, Cabecalho, Paginacao, Selo } from '@/components/ui';
import { api, formatarDocumento, formatarTelefone } from '@/lib/api';

/** O mesmo cadastro pode ter vários papéis; cada aba lista um deles. */
const PAPEIS = [
  { papel: 'cliente', aba: 'Clientes', novo: 'Novo cliente' },
  { papel: 'fornecedor', aba: 'Fornecedores', novo: 'Novo fornecedor' },
  { papel: 'vendedor', aba: 'Vendedores', novo: 'Novo vendedor' },
  { papel: 'tecnico', aba: 'Técnicos', novo: 'Novo técnico' },
];

function ListaPessoas() {
  const router = useRouter();
  const params = useSearchParams();
  const papel = (PAPEIS.find((x) => x.papel === params.get('papel')) ?? PAPEIS[0]).papel;
  const atual = PAPEIS.find((x) => x.papel === papel)!;
  /** Cadastro recém-salvo: aparece no topo, destacado. */
  const destaque = params.get('destaque');
  const [salvo, setSalvo] = useState<any | null>(null);
  const [busca, setBusca] = useState('');
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ dados: any[]; total: number; porPagina: number }>({ dados: [], total: 0, porPagina: 20 });

  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams({ papel, pagina: String(pagina), ...(busca ? { busca } : {}) });
      api(`/pessoas?${q}`).then(setRes);
    }, 250);
    return () => clearTimeout(t);
  }, [papel, busca, pagina]);

  useEffect(() => {
    if (!destaque) return setSalvo(null);
    api(`/pessoas/${destaque}`).then(setSalvo).catch(() => setSalvo(null));
  }, [destaque]);

  const linhas = salvo && !busca ? [salvo, ...res.dados.filter((p) => p.id !== salvo.id)] : res.dados;

  const aba = (p: string, rotulo: string) => (
    <button
      key={p}
      onClick={() => {
        setPagina(1);
        router.push(`/pessoas?papel=${p}`);
      }}
      className={`shrink-0 border-b-2 px-4 py-2 text-sm ${papel === p ? 'border-marca font-medium text-marca' : 'border-transparent text-slate-500'}`}
    >
      {rotulo}
    </button>
  );

  return (
    <>
      <Cabecalho titulo={atual.aba}>
        <BotaoLink href={`/pessoas/novo?papel=${papel}`}>{atual.novo}</BotaoLink>
      </Cabecalho>
      {/* No celular as abas rolam de lado, sem quebrar a tela. */}
      <div className="-mx-4 mb-4 flex overflow-x-auto border-b px-4 md:mx-0 md:px-0">
        {PAPEIS.map((x) => aba(x.papel, x.aba))}
      </div>
      {salvo && (
        <div className="mb-4 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          Cadastro de <strong>{salvo.nomeFantasia || salvo.nome}</strong> salvo.
        </div>
      )}
      <input
        placeholder="Buscar por nome, CPF/CNPJ ou e-mail"
        value={busca}
        onChange={(e) => {
          setBusca(e.target.value);
          setPagina(1);
        }}
        className="mb-4 w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
      />
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Nome</th>
              <th className="p-3">CPF/CNPJ</th>
              <th className="p-3">WhatsApp</th>
              <th className="p-3">Cidade</th>
              <th className="p-3">Situação</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((p) => (
              <tr key={p.id} className={`border-t ${p.id === destaque ? 'bg-marca-clara' : 'hover:bg-slate-50'}`}>
                <td className="p-3">
                  <Link href={`/pessoas/${p.id}`} className="font-medium text-marca">
                    {p.nomeFantasia || p.nome}
                  </Link>
                  {p.nomeFantasia && <div className="text-xs text-slate-500">{p.nome}</div>}
                </td>
                <td className="p-3">{formatarDocumento(p.documento)}</td>
                <td className="p-3">{formatarTelefone(p.whatsapp)}</td>
                <td className="p-3">{p.cidade ? `${p.cidade}/${p.uf}` : ''}</td>
                <td className="p-3">
                  <Selo texto={p.situacao} cor={p.situacao === 'ATIVO' ? 'verde' : p.situacao === 'INADIMPLENTE' ? 'vermelho' : 'cinza'} />
                </td>
              </tr>
            ))}
            {!linhas.length && (
              <tr>
                <td colSpan={5} className="p-6 text-center text-slate-500">
                  Nenhum cadastro encontrado.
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

export default function Pagina() {
  return (
    <Suspense>
      <ListaPessoas />
    </Suspense>
  );
}
