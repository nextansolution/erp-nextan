'use client';

import { FileText, HandCoins, Printer, Receipt, ReceiptText, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Acao, MenuAcoes } from '@/components/MenuAcoes';
import { Aviso, BotaoLink, Cabecalho, Paginacao, Selo } from '@/components/ui';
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
  const router = useRouter();
  const perfil = lerSessao()?.usuario.perfil;
  const pode = perfil !== 'LEITURA';
  const financeiro = perfil === 'ADMIN' || perfil === 'FINANCEIRO';
  const [erro, setErro] = useState('');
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

  /** Opções do botão Ações de cada OS. */
  function acoes(o: any): Acao[] {
    const emAberto = ['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO'].includes(o.status);
    const faturar: Acao =
      o.status === 'FATURADA'
        ? { rotulo: 'Ver no financeiro', icone: Wallet, dica: 'Contas a receber deste cliente', aoClicar: () => router.push(`/receber?pessoaId=${o.cliente.id}`) }
        : o.status === 'CANCELADA'
          ? { rotulo: 'Faturar', icone: HandCoins, dica: 'OS cancelada', desabilitada: true, aoClicar: () => undefined }
          : !financeiro
            ? { rotulo: 'Faturar', icone: HandCoins, dica: 'Só o financeiro fatura', desabilitada: true, aoClicar: () => undefined }
            : Number(o.total) <= 0
              ? { rotulo: 'Faturar', icone: HandCoins, dica: 'OS sem valor', desabilitada: true, aoClicar: () => undefined }
              : emAberto
                ? { rotulo: 'Concluir e faturar', icone: HandCoins, dica: 'Conclui a OS e lança no Financeiro', aoClicar: () => concluirEFaturar(o) }
                : { rotulo: 'Faturar', icone: HandCoins, dica: 'Lança as contas a receber no Financeiro', aoClicar: () => router.push(`/os/${o.id}?faturar=1`) };
    const nota = (rotulo: string, dica: string, tipo: string): Acao => ({ rotulo, icone: tipo === 'nfse' ? ReceiptText : Receipt, dica, selo: 'em breve', aoClicar: () => router.push(`/fiscal/${tipo}?os=${o.id}`) });
    return [
      { rotulo: 'Abrir', icone: FileText, aoClicar: () => router.push(`/os/${o.id}`) },
      { rotulo: 'Imprimir', icone: Printer, aoClicar: () => window.open(`/imprimir/os/${o.id}`, '_blank') },
      faturar,
      nota('Emitir NFS-e', 'Nota fiscal de serviço', 'nfse'),
      ...(o.temProduto ? [nota('Emitir NF-e', 'Nota fiscal dos produtos da OS', 'nfe')] : []),
    ];
  }

  async function concluirEFaturar(o: any) {
    setErro('');
    try {
      await api(`/ordens-servico/${o.id}/status`, { metodo: 'POST', corpo: { status: 'CONCLUIDA' } });
      router.push(`/os/${o.id}?faturar=1`);
    } catch (e: any) {
      setErro(`OS ${o.numero}: ${e.message}`);
    }
  }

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
      {erro && <Aviso>{erro}</Aviso>}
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
              <th className="p-3">
                <span className="sr-only">Ações</span>
              </th>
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
                <td className="p-3 text-right">
                  <MenuAcoes titulo={`OS ${o.numero} · ${o.cliente.nomeFantasia || o.cliente.nome}`} acoes={acoes(o)} />
                </td>
              </tr>
            ))}
            {!res.dados.length && (
              <tr>
                <td colSpan={8} className="p-6 text-center text-slate-500">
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
