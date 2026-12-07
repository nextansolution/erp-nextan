'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { History, X } from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { HistoricoPessoa } from '@/components/HistoricoPessoa';
import { BotaoLink, Cabecalho, Paginacao, Selo } from '@/components/ui';
import { api, formatarDocumento, formatarMoeda, formatarTelefone } from '@/lib/api';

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
  /** Cadastro com o painel de histórico aberto. */
  const [historico, setHistorico] = useState<any | null>(null);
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
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((p) => (
              <tr key={p.id} className={`border-t ${p.id === destaque ? 'bg-marca-clara' : 'hover:bg-slate-50'}`}>
                <td className={`p-3 ${Number(p.vencido) > 0 ? 'border-l-4 border-l-red-500' : ''}`}>
                  <Link href={`/pessoas/${p.id}`} className="font-medium text-marca">
                    {p.nomeFantasia || p.nome}
                  </Link>
                  {p.nomeFantasia && <div className="text-xs text-slate-500">{p.nome}</div>}
                  {Number(p.vencido) > 0 && (
                    <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-600" /> Em atraso: {formatarMoeda(p.vencido)}
                    </div>
                  )}
                </td>
                <td className="p-3">{formatarDocumento(p.documento)}</td>
                <td className="p-3">{formatarTelefone(p.whatsapp)}</td>
                <td className="p-3">{p.cidade ? `${p.cidade}/${p.uf}` : ''}</td>
                <td className="p-3">
                  <Selo texto={p.situacao} cor={p.situacao === 'ATIVO' ? 'verde' : p.situacao === 'INADIMPLENTE' ? 'vermelho' : 'cinza'} />
                </td>
                <td className="p-3 text-right">
                  <button
                    onClick={() => setHistorico(p)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:border-marca hover:text-marca"
                  >
                    <History className="h-4 w-4" aria-hidden /> Histórico
                  </button>
                </td>
              </tr>
            ))}
            {!linhas.length && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-slate-500">
                  Nenhum cadastro encontrado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Paginacao pagina={pagina} total={res.total} porPagina={res.porPagina} ir={setPagina} />

      {/* Painel lateral com o histórico; no celular ocupa a tela toda. */}
      {historico && (
        <>
          <div className="fixed inset-0 z-40 bg-black/30" onClick={() => setHistorico(null)} />
          <aside className="fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-slate-50 shadow-2xl sm:w-[28rem]">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
              <div className="min-w-0">
                <div className="text-xs text-slate-500">Histórico</div>
                <div className="truncate font-semibold">{historico.nomeFantasia || historico.nome}</div>
              </div>
              <div className="flex items-center gap-2">
                <Link href={`/pessoas/${historico.id}`} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:border-marca hover:text-marca">
                  Abrir cadastro
                </Link>
                <button onClick={() => setHistorico(null)} aria-label="Fechar" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              <HistoricoPessoa id={historico.id} />
            </div>
          </aside>
        </>
      )}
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
