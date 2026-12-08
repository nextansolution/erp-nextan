'use client';

import { Ban, CheckSquare, FileText, Layers, HandCoins, Mail, MessageCircle, Printer, Receipt, ReceiptText, Trash2, Undo2, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Dialogo } from '@/components/Dialogo';
import { Acao, MenuAcoes } from '@/components/MenuAcoes';
import { Aviso, Botao, BotaoLink, Cabecalho, Campo, Paginacao, Selo } from '@/components/ui';
import { api, formatarMoeda, lerSessao } from '@/lib/api';
import { PRIORIDADE, STATUS_OS } from '@/lib/os';

const ABAS = [
  { v: 'EM_ABERTO', r: 'Em aberto' },
  { v: 'CONCLUIDA', r: 'Concluídas (a faturar)' },
  { v: 'FATURADA', r: 'Faturadas' },
  { v: 'CANCELADA', r: 'Canceladas' },
  { v: 'AGRUPADA', r: 'Agrupadas' },
  { v: '', r: 'Todas' },
];

export default function OrdensServico() {
  const router = useRouter();
  const perfil = lerSessao()?.usuario.perfil;
  const pode = perfil !== 'LEITURA';
  const financeiro = perfil === 'ADMIN' || perfil === 'FINANCEIRO';
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [recarga, setRecarga] = useState(0);
  /** Ação que pede confirmação (cancelar, estornar, excluir). */
  const [confirmar, setConfirmar] = useState<{ titulo: string; texto: string; botao: string; executar: () => Promise<unknown> } | null>(null);
  const [email, setEmail] = useState<{ os: any; para: string; assunto: string; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  /** OS marcadas para agrupar (vale entre páginas e abas). */
  const [marcadas, setMarcadas] = useState<Record<string, { numero: number; clienteId: string; cliente: string }>>({});
  const [agrupar, setAgrupar] = useState(false);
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
  }, [busca, status, pagina, recarga]);

  const agrupavel = (o: any) => pode && ['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA'].includes(o.status);
  function marcar(o: any) {
    setMarcadas((m) => {
      const n = { ...m };
      if (n[o.id]) delete n[o.id];
      else n[o.id] = { numero: o.numero, clienteId: o.cliente.id, cliente: o.cliente.nomeFantasia || o.cliente.nome };
      return n;
    });
  }
  const listaMarcadas = Object.entries(marcadas)
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => a.numero - b.numero);
  const clientesMarcados = new Set(listaMarcadas.map((m) => m.clienteId));

  async function agruparMarcadas() {
    setErro('');
    setOcupado(true);
    try {
      const nova = await api('/ordens-servico/agrupar', { metodo: 'POST', corpo: { ids: listaMarcadas.map((m) => m.id) } });
      setMarcadas({});
      setAgrupar(false);
      router.push(`/os/${nova.id}`);
    } catch (e: any) {
      setErro(e.message);
      setAgrupar(false);
    } finally {
      setOcupado(false);
    }
  }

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
    const nome = `OS ${o.numero}`;
    const lista: Acao[] = [
      { rotulo: 'Abrir', icone: FileText, aoClicar: () => router.push(`/os/${o.id}`) },
      { rotulo: 'Imprimir', icone: Printer, aoClicar: () => window.open(`/imprimir/os/${o.id}`, '_blank') },
      { rotulo: 'Enviar por e-mail', icone: Mail, dica: 'Você revisa o texto antes de enviar', desabilitada: !pode, aoClicar: () => prepararEmail(o) },
      { rotulo: 'Enviar por WhatsApp', icone: MessageCircle, selo: 'em breve', dica: 'Pela API oficial do WhatsApp', aoClicar: () => router.push('/integracoes') },
      ...(agrupavel(o)
        ? [{ rotulo: marcadas[o.id] ? 'Desmarcar do agrupamento' : 'Agrupar com outras OS', icone: Layers, dica: 'Marque outras OS do mesmo cliente', aoClicar: () => marcar(o) }]
        : []),
      faturar,
      nota('Emitir NFS-e', 'Nota fiscal de serviço', 'nfse'),
      ...(o.temProduto ? [nota('Emitir NF-e', 'Nota fiscal dos produtos da OS', 'nfe')] : []),
    ];
    if (o.status === 'FATURADA' && financeiro)
      lista.push({
        rotulo: 'Estornar faturamento',
        icone: Undo2,
        dica: 'Cancela as contas a receber e os boletos',
        aoClicar: () =>
          setConfirmar({
            titulo: `Estornar o faturamento da ${nome}?`,
            texto: 'As contas a receber desta OS são canceladas, os boletos/Pix ainda abertos são cancelados no banco e a OS volta para concluída. Se o cliente já pagou alguma parcela, estorne o recebimento em Contas a receber antes.',
            botao: 'Sim, estornar',
            executar: () => api(`/ordens-servico/${o.id}/estornar`, { metodo: 'POST' }),
          }),
      });
    if (emAberto && pode)
      lista.push({
        rotulo: 'Cancelar OS',
        icone: Ban,
        aoClicar: () =>
          setConfirmar({
            titulo: `Cancelar a ${nome}?`,
            texto: 'A OS fica como cancelada e não pode mais ser alterada nem faturada. Não dá para desfazer.',
            botao: 'Sim, cancelar',
            executar: () => api(`/ordens-servico/${o.id}/status`, { metodo: 'POST', corpo: { status: 'CANCELADA' } }),
          }),
      });
    if (perfil === 'ADMIN')
      lista.push({
        rotulo: 'Excluir',
        icone: Trash2,
        desabilitada: o.status === 'FATURADA',
        dica: o.status === 'FATURADA' ? 'Estorne o faturamento antes' : 'Some das listas; fica guardada no histórico',
        aoClicar: () =>
          setConfirmar({
            titulo: `Excluir a ${nome}?`,
            texto: 'A OS some das listas e do histórico do cliente. Ela continua guardada no banco e na auditoria, e o número não é reaproveitado.',
            botao: 'Sim, excluir',
            executar: () => api(`/ordens-servico/${o.id}`, { metodo: 'DELETE' }),
          }),
      });
    return lista;
  }

  async function executarConfirmado() {
    if (!confirmar) return;
    setErro('');
    setOk('');
    setOcupado(true);
    try {
      await confirmar.executar();
      setOk('Pronto.');
      setConfirmar(null);
      setRecarga((n) => n + 1);
    } catch (e: any) {
      setErro(e.message);
      setConfirmar(null);
    } finally {
      setOcupado(false);
    }
  }

  /** Monta o e-mail da OS para o usuário revisar; nada sai sem ele clicar em Enviar. */
  async function prepararEmail(o: any) {
    setErro('');
    try {
      const [d, cliente, empresa] = await Promise.all([api(`/ordens-servico/${o.id}`), api(`/pessoas/${o.cliente.id}`), api('/empresa')]);
      const moeda = (v: string) => formatarMoeda(v);
      const linhas = [
        `Olá, ${cliente.nomeFantasia || cliente.nome}.`,
        '',
        `Segue a ordem de serviço nº ${d.numero}, de ${new Date(d.dataAbertura + 'T12:00').toLocaleDateString('pt-BR')}.`,
        '',
        ...(d.equipamento ? [`Equipamentos: ${d.equipamento}`] : []),
        `${empresa.segmento === 'INFORMATICA' ? 'Problema relatado' : 'Solicitação'}: ${d.solicitacao}`,
        ...(d.solucao ? [`${empresa.segmento === 'INFORMATICA' ? 'Laudo técnico' : 'Serviço realizado'}: ${d.solucao}`] : []),
        '',
        ...d.itens.map((i: any) => `- ${Number(i.quantidade).toLocaleString('pt-BR')}x ${i.descricao}: ${moeda(String(Number(i.quantidade) * Number(i.valorUnitario)))}`),
        ...(Number(d.desconto) > 0 ? [`Desconto: -${moeda(d.desconto)}`] : []),
        `Total: ${moeda(d.total)}`,
        ...(d.condicaoPagamento ? [`Pagamento: ${d.condicaoPagamento}`] : []),
        ...(d.garantiaDias != null ? [`Garantia: ${d.garantiaDias} dias a partir da entrega`] : []),
        '',
        'Qualquer dúvida, é só responder este e-mail.',
        '',
        empresa.nomeFantasia || empresa.razaoSocial,
      ];
      setEmail({ os: o, para: cliente.email || cliente.emailCobranca || '', assunto: `Ordem de serviço nº ${d.numero} - ${empresa.nomeFantasia || empresa.razaoSocial}`, texto: linhas.join('\n') });
    } catch (e: any) {
      setErro(e.message);
    }
  }

  async function enviarEmail() {
    if (!email) return;
    setErro('');
    setOcupado(true);
    try {
      const m = await api('/mensagens', { metodo: 'POST', corpo: { pessoaId: email.os.cliente.id, para: email.para, assunto: email.assunto, texto: email.texto } });
      if (m.status === 'ERRO') throw new Error(`O servidor de e-mail recusou: ${m.erro}`);
      setOk(`E-mail da OS ${email.os.numero} enviado para ${email.para}.`);
      setEmail(null);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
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
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {confirmar && (
        <Dialogo titulo={confirmar.titulo} aoFechar={() => setConfirmar(null)}>
          <p className="text-sm text-slate-600">{confirmar.texto}</p>
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Botao type="button" variante="secundario" onClick={() => setConfirmar(null)}>
              Voltar
            </Botao>
            <Botao type="button" variante="perigo" disabled={ocupado} onClick={executarConfirmado}>
              {ocupado ? 'Aguarde…' : confirmar.botao}
            </Botao>
          </div>
        </Dialogo>
      )}
      {email && (
        <Dialogo titulo={`Enviar a OS ${email.os.numero} por e-mail`} aoFechar={() => setEmail(null)}>
          <div className="space-y-3">
            <Campo rotulo="Para" type="email" value={email.para} onChange={(e) => setEmail({ ...email, para: e.target.value })} placeholder="e-mail do cliente" />
            <Campo rotulo="Assunto" value={email.assunto} onChange={(e) => setEmail({ ...email, assunto: e.target.value })} />
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Mensagem</span>
              <textarea
                rows={12}
                value={email.texto}
                onChange={(e) => setEmail({ ...email, texto: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20"
              />
            </label>
            <p className="text-xs text-slate-500">Sai pela caixa de e-mail da empresa e fica no histórico do cliente. A observação interna e as observações marcadas "só a equipe" não vão no e-mail.</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Botao type="button" variante="secundario" onClick={() => setEmail(null)}>
                Voltar
              </Botao>
              <Botao type="button" disabled={ocupado || !email.para.trim()} onClick={enviarEmail}>
                {ocupado ? 'Enviando…' : 'Enviar'}
              </Botao>
            </div>
          </div>
        </Dialogo>
      )}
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
                  <span className="inline-flex items-center gap-2">
                    {agrupavel(o) && (
                      <input
                        type="checkbox"
                        aria-label={`Marcar a OS ${o.numero} para agrupar`}
                        checked={!!marcadas[o.id]}
                        onChange={() => marcar(o)}
                        className="h-5 w-5 accent-marca md:h-4 md:w-4"
                      />
                    )}
                    <Link href={`/os/${o.id}`} className="font-medium text-marca">
                      {o.numero}
                    </Link>
                  </span>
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
      {listaMarcadas.length > 0 && (
        <>
          <div className="h-24" aria-hidden />
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur md:left-[var(--menu)]">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2">
              <CheckSquare className="h-5 w-5 text-marca" aria-hidden />
              <span className="text-sm">
                <b>{listaMarcadas.length}</b> OS marcada{listaMarcadas.length > 1 ? 's' : ''}: {listaMarcadas.map((m) => m.numero).join(', ')}
                {clientesMarcados.size > 1 && <span className="block text-xs text-red-700">Marque só OS do mesmo cliente.</span>}
                {listaMarcadas.length === 1 && <span className="block text-xs text-slate-500">Marque mais uma OS do mesmo cliente.</span>}
              </span>
              <div className="ml-auto flex gap-2">
                <Botao type="button" variante="secundario" onClick={() => setMarcadas({})}>
                  Limpar
                </Botao>
                <Botao type="button" disabled={listaMarcadas.length < 2 || clientesMarcados.size > 1} onClick={() => setAgrupar(true)}>
                  Agrupar
                </Botao>
              </div>
            </div>
          </div>
        </>
      )}
      {agrupar && (
        <Dialogo titulo={`Agrupar ${listaMarcadas.length} OS de ${listaMarcadas[0]?.cliente}?`} aoFechar={() => setAgrupar(false)}>
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              Uma OS nova é aberta com tudo das OS {listaMarcadas.map((m) => m.numero).join(', ')}: itens, equipamentos, textos, observações e fotos.
            </p>
            <p>As OS originais não são apagadas: ficam com a situação "Agrupada", com um link para a nova, e não podem mais ser alteradas.</p>
            <p>Se todas já estiverem concluídas, a nova já fica pronta para faturar.</p>
          </div>
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Botao type="button" variante="secundario" onClick={() => setAgrupar(false)}>
              Voltar
            </Botao>
            <Botao type="button" disabled={ocupado} onClick={agruparMarcadas}>
              {ocupado ? 'Agrupando…' : 'Sim, agrupar'}
            </Botao>
          </div>
        </Dialogo>
      )}
    </>
  );
}
