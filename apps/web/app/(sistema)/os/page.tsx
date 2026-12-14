'use client';

import { Ban, CheckCircle2, CheckSquare, Clock, PlayCircle, FileText, Layers, HandCoins, Mail, MessageCircle, Printer, Receipt, ReceiptText, Trash2, Undo2, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MouseEvent, useEffect, useState } from 'react';
import { Dialogo } from '@/components/Dialogo';
import { EnviarOsEmail } from '@/components/EnviarOsEmail';
import { Estornar, textoEstorno } from '@/components/Estornar';
import { Acao, MenuAcoes } from '@/components/MenuAcoes';
import { Aviso, Botao, BotaoLink, Cabecalho, Paginacao, Selo } from '@/components/ui';
import { api, formatarMoeda, lerSessao } from '@/lib/api';
import { CLASSE_DESTAQUE, lerDestaque, rolarAte } from '@/lib/destaque';
import { mensagemNota } from '@/lib/nfse';
import { NotaEmitida } from '@/components/NotaEmitida';
import { PRIORIDADE, STATUS_OS, TRANSICOES_OS } from '@/lib/os';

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
  /** OS que está sendo estornada (abre a confirmação com tudo o que está ligado). */
  const [estornar, setEstornar] = useState<string | null>(null);
  /** Ação que pede confirmação (cancelar, excluir). */
  const [confirmar, setConfirmar] = useState<{ titulo: string; texto: string; botao: string; executar: () => Promise<unknown> } | null>(null);
  const [email, setEmail] = useState<{ id: string; numero: number; topo?: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  /** NFS-e da OS: dados que a nota vai levar, para o usuário escolher entre emitir agora ou revisar. */
  /** `enviarDepois`: ao autorizar a nota, já abre o e-mail com a nota e os boletos da OS. */
  const [notaOs, setNotaOs] = useState<{ os: any; dados: any; enviarDepois: boolean } | null>(null);
  const [notaEmitida, setNotaEmitida] = useState<any>(null);
  /** OS marcadas para agrupar (vale entre páginas e abas). */
  const [marcadas, setMarcadas] = useState<Record<string, { numero: number; clienteId: string; cliente: string }>>({});
  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState('EM_ABERTO');
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ dados: any[]; total: number; porPagina: number }>({ dados: [], total: 0, porPagina: 50 });
  /** OS que acabou de ser salva: a lista abre na aba dela, com ela destacada. */
  const [destaque, setDestaque] = useState<string | null>(null);

  useEffect(() => {
    const d = lerDestaque();
    if (!d) return;
    setDestaque(d.id);
    setStatus(['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO'].includes(d.status) ? 'EM_ABERTO' : ABAS.some((a) => a.v === d.status) ? d.status : '');
    setOk(`OS ${d.numero} salva.`);
  }, []);
  useEffect(() => {
    if (destaque && res.dados.some((o) => o.id === destaque)) rolarAte(destaque);
  }, [res, destaque]);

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

  /** Abre a OS nova já preenchida; as marcadas só ficam "Agrupada" quando ela for salva. */
  function agruparMarcadas() {
    router.push(`/os/novo?agrupar=${listaMarcadas.map((m) => m.id).join(',')}`);
  }

  /**
   * Clique em qualquer parte da linha (ou do cartão, no celular) abre a OS. Não abre quando o clique foi
   * num botão, link, caixa de marcar ou menu (que tem a ação dele), nem quando a pessoa está selecionando texto.
   */
  function abrirAoClicar(e: MouseEvent<HTMLTableRowElement>, id: string) {
    const alvo = e.target as HTMLElement;
    // Menus abrem fora da linha (portal), mas o clique deles ainda "sobe" até aqui pelo React.
    if (!e.currentTarget.contains(alvo)) return;
    if (alvo.closest('a, button, input, select, textarea, label, [role="menu"], [role="dialog"]')) return;
    if (window.getSelection()?.toString()) return;
    router.push(`/os/${id}`);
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
    const semNota = o.status === 'CANCELADA' || o.status === 'AGRUPADA';
    const nfse: Acao = !financeiro
      ? { rotulo: 'Emitir NFS-e', icone: ReceiptText, dica: 'Só o administrador ou o financeiro emite nota', desabilitada: true, aoClicar: () => undefined }
      : semNota
        ? { rotulo: 'Emitir NFS-e', icone: ReceiptText, dica: o.status === 'CANCELADA' ? 'OS cancelada' : 'Emita pela OS que agrupou esta', desabilitada: true, aoClicar: () => undefined }
        : { rotulo: 'Emitir NFS-e', icone: ReceiptText, dica: 'Nota fiscal dos serviços da OS', aoClicar: () => prepararNfse(o) };
    const nome = `OS ${o.numero}`;
    const lista: Acao[] = [
      { rotulo: 'Abrir', icone: FileText, aoClicar: () => router.push(`/os/${o.id}`) },
      { rotulo: 'Imprimir', icone: Printer, aoClicar: () => window.open(`/imprimir/os/${o.id}`, '_blank') },
      { rotulo: 'Enviar por e-mail', icone: Mail, dica: 'Você revisa o texto antes de enviar', desabilitada: !pode, aoClicar: () => setEmail(o) },
      { rotulo: 'Enviar por WhatsApp', icone: MessageCircle, selo: 'em breve', dica: 'Pela API oficial do WhatsApp', aoClicar: () => router.push('/integracoes') },
      ...(agrupavel(o)
        ? [{ rotulo: marcadas[o.id] ? 'Desmarcar do agrupamento' : 'Agrupar com outras OS', icone: Layers, dica: 'Marque outras OS do mesmo cliente', aoClicar: () => marcar(o) }]
        : []),
      faturar,
      nfse,
      ...(o.temProduto ? [{ rotulo: 'Emitir NF-e', icone: Receipt, dica: 'Nota fiscal dos produtos da OS', selo: 'em breve', aoClicar: () => router.push(`/fiscal/nfe?os=${o.id}`) }] : []),
    ];
    if (o.status === 'FATURADA' && financeiro)
      lista.push({
        rotulo: 'Estornar',
        icone: Undo2,
        dica: 'Desfaz o financeiro, os boletos e a NFS-e; a OS volta para concluída',
        aoClicar: () => setEstornar(o.id),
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

  /** Busca o que a NFS-e da OS vai levar e abre a escolha: emitir agora ou abrir a tela de emissão. */
  async function prepararNfse(o: any) {
    setErro('');
    setOk('');
    try {
      setNotaOs({ os: o, dados: await api(`/nfse/os/${o.id}`), enviarDepois: o.boletosAbertos > 0 });
    } catch (e: any) {
      setErro(e.message);
    }
  }

  async function emitirNfseAgora() {
    if (!notaOs) return;
    setOcupado(true);
    try {
      const n = await api<any>(`/nfse/os/${notaOs.os.id}`, { metodo: 'POST', corpo: {} });
      if (n.status === 'EMITIDA' && notaOs.enviarDepois)
        setEmail({ id: notaOs.os.id, numero: notaOs.os.numero, topo: `NFS-e${n.numero ? ` nº ${n.numero}` : ''} emitida. Confira abaixo o que vai para o cliente e clique em Enviar.` });
      else if (n.status === 'EMITIDA') setNotaEmitida(n);
      else if (n.status === 'PENDENTE') setOk(`A nota da OS ${notaOs.os.numero} foi enviada, mas o governo ainda não respondeu. Confira em Fiscal › NFS-e (botão Atualizar).`);
      else setErro(mensagemNota(n));
      setNotaOs(null);
    } catch (e: any) {
      setErro(e.message);
      setNotaOs(null);
    } finally {
      setOcupado(false);
    }
  }

  /** OS no boleto que ainda não foi faturada: oferece faturar + boleto + nota + e-mail de uma vez. */
  const tudoDeUmaVez = (o: any) =>
    financeiro && o.formaPagamento === 'BOLETO' && Number(o.total) > 0 && ['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA'].includes(o.status);

  /** Opções do botão da coluna Situação: só as mudanças que a OS aceita. */
  function opcoesSituacao(o: any): Acao[] {
    const icones: Record<string, Acao['icone']> = { EM_ANDAMENTO: PlayCircle, AGUARDANDO: Clock, CONCLUIDA: CheckCircle2, CANCELADA: Ban };
    const dicas: Record<string, string> = {
      EM_ANDAMENTO: o.status === 'CONCLUIDA' ? 'Reabre a OS para continuar o serviço' : 'O serviço começou',
      AGUARDANDO: 'Esperando peça, cliente ou aprovação',
      CONCLUIDA: 'Serviço pronto; a OS vai para "Concluídas (a faturar)"',
      CANCELADA: 'Não dá para desfazer',
    };
    return (TRANSICOES_OS[o.status] ?? []).map((s) => ({
      rotulo: STATUS_OS[s].rotulo,
      icone: icones[s],
      dica: dicas[s],
      aoClicar: () =>
        s === 'CANCELADA'
          ? setConfirmar({
              titulo: `Cancelar a OS ${o.numero}?`,
              texto: 'A OS fica como cancelada e não pode mais ser alterada nem faturada. Não dá para desfazer.',
              botao: 'Sim, cancelar',
              executar: () => api(`/ordens-servico/${o.id}/status`, { metodo: 'POST', corpo: { status: 'CANCELADA' } }),
            })
          : mudarSituacao(o, s),
    }));
  }

  async function mudarSituacao(o: any, s: string) {
    setErro('');
    try {
      await api(`/ordens-servico/${o.id}/status`, { metodo: 'POST', corpo: { status: s } });
      setOk(`OS ${o.numero} agora está ${STATUS_OS[s].rotulo.toLowerCase()}.`);
      setRecarga((r) => r + 1);
    } catch (e: any) {
      setErro(`OS ${o.numero}: ${e.message}`);
    }
  }

  /** `tudo`: a tela da OS abre o faturamento já marcando "emitir a NFS-e" e "enviar tudo por e-mail". */
  async function concluirEFaturar(o: any, tudo = false) {
    setErro('');
    try {
      if (o.status !== 'CONCLUIDA') await api(`/ordens-servico/${o.id}/status`, { metodo: 'POST', corpo: { status: 'CONCLUIDA' } });
      router.push(`/os/${o.id}?faturar=1${tudo ? '&tudo=1' : ''}`);
    } catch (e: any) {
      setErro(`OS ${o.numero}: ${e.message}`);
    }
  }

  return (
    <>
      {notaEmitida && <NotaEmitida nota={notaEmitida} aoFechar={() => setNotaEmitida(null)} />}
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
      {estornar && (
        <Estornar
          caminho={`/ordens-servico/${estornar}`}
          aoFechar={() => setEstornar(null)}
          aoEstornar={(r) => {
            setEstornar(null);
            setErro('');
            setOk(textoEstorno(r));
            setRecarga((n) => n + 1);
          }}
        />
      )}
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
      {notaOs && (
        <Dialogo titulo={`NFS-e da OS ${notaOs.os.numero}`} aoFechar={() => setNotaOs(null)}>
          {notaOs.dados.notaExistente ? (
            <p className="text-sm text-slate-600">
              Esta OS já tem NFS-e{notaOs.dados.notaExistente.numero ? ` nº ${notaOs.dados.notaExistente.numero}` : ''} (
              {notaOs.dados.notaExistente.status === 'EMITIDA' ? 'autorizada' : 'aguardando o governo'}). Para emitir outra, cancele a atual em{' '}
              <Link href="/fiscal/nfse" className="font-medium text-marca underline">
                Fiscal › NFS-e
              </Link>
              .
            </p>
          ) : (
            <>
              <dl className="space-y-2 text-sm">
                <div>
                  <dt className="text-slate-500">Cliente</dt>
                  <dd className="font-medium text-slate-800">{notaOs.dados.cliente?.nome}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Descrição do serviço</dt>
                  <dd className="text-slate-800">{notaOs.dados.descricao}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Valor dos serviços</dt>
                  <dd className="font-medium text-slate-800">{formatarMoeda(notaOs.dados.valor)}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-slate-500">A nota leva só os serviços da OS (produtos vão na NF-e). Se a OS tem desconto, a parte dos serviços já está descontada.</p>
              {tudoDeUmaVez(notaOs.os) && (
                <div className="mt-4 rounded-lg border border-marca/40 bg-marca/5 p-3 text-sm">
                  <p className="font-medium text-slate-800">Esta OS é paga no boleto e ainda não foi faturada.</p>
                  <p className="mt-1 text-slate-600">Quer fazer tudo de uma vez? O ERP fatura, emite o boleto e esta nota e abre o e-mail para o cliente com tudo junto (você confere antes de enviar).</p>
                  <Botao type="button" className="mt-3 w-full sm:w-auto" disabled={ocupado} onClick={() => concluirEFaturar(notaOs.os, true)}>
                    Faturar, emitir e enviar tudo
                  </Botao>
                </div>
              )}
              {notaOs.os.boletosAbertos > 0 && (
                <label className="mt-4 flex items-start gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-5 w-5 shrink-0 accent-marca"
                    checked={notaOs.enviarDepois}
                    onChange={(e) => setNotaOs({ ...notaOs, enviarDepois: e.target.checked })}
                  />
                  <span>
                    Depois de emitir, enviar a nota e {notaOs.os.boletosAbertos === 1 ? 'o boleto' : `os ${notaOs.os.boletosAbertos} boletos`} por e-mail ao cliente (você confere antes)
                  </span>
                </label>
              )}
            </>
          )}
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Botao type="button" variante="secundario" onClick={() => setNotaOs(null)}>
              Voltar
            </Botao>
            {!notaOs.dados.notaExistente && (
              <>
                <Botao type="button" variante="secundario" onClick={() => router.push(`/fiscal/nfse?os=${notaOs.os.id}`)}>
                  Abrir tela de emissão
                </Botao>
                <Botao type="button" disabled={ocupado || Number(notaOs.dados.valor) <= 0} onClick={emitirNfseAgora}>
                  {ocupado ? 'Emitindo…' : 'Emitir agora'}
                </Botao>
              </>
            )}
          </div>
          {!notaOs.dados.notaExistente && Number(notaOs.dados.valor) <= 0 && <p className="mt-2 text-xs text-amber-700">Esta OS não tem serviços com valor.</p>}
        </Dialogo>
      )}
      {email && (
        <EnviarOsEmail
          os={email}
          topo={email.topo && <Aviso tipo="ok">{email.topo}</Aviso>}
          aoFechar={() => setEmail(null)}
          aoEnviar={(texto) => {
            setEmail(null);
            setOk(texto);
          }}
        />
      )}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Nº</th>
              <th className="p-3">Data</th>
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
              <tr
                key={o.id}
                data-doc={o.id}
                onClick={(e) => abrirAoClicar(e, o.id)}
                className={`cursor-pointer border-t ${destaque === o.id ? CLASSE_DESTAQUE : 'hover:bg-slate-50'}`}
              >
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
                    {o.orcamento && <Selo texto="Orçamento" cor="amarelo" />}
                  </span>
                </td>
                <td className="whitespace-nowrap p-3">{o.dataAbertura ? new Date(o.dataAbertura + 'T12:00').toLocaleDateString('pt-BR') : ''}</td>
                <td className="p-3">{o.cliente.nomeFantasia || o.cliente.nome}</td>
                <td className="max-w-sm truncate p-3">
                  <Link href={`/os/${o.id}`}>{o.solicitacao}</Link>
                </td>
                <td className={`p-3 ${o.prioridade === 'URGENTE' || o.prioridade === 'ALTA' ? 'font-medium text-red-700' : ''}`}>{PRIORIDADE[o.prioridade]}</td>
                <td className="p-3">{o.previsao ? new Date(o.previsao + 'T12:00').toLocaleDateString('pt-BR') : ''}</td>
                <td className="p-3 text-right">{formatarMoeda(o.total)}</td>
                <td className="p-3">
                  {pode && TRANSICOES_OS[o.status] ? (
                    <MenuAcoes
                      titulo={`Mudar a situação da OS ${o.numero}`}
                      rotulo={`Situação: ${STATUS_OS[o.status].rotulo}. Mudar a situação da OS ${o.numero}`}
                      gatilho={<Selo texto={STATUS_OS[o.status].rotulo} cor={STATUS_OS[o.status].cor} />}
                      acoes={opcoesSituacao(o)}
                    />
                  ) : (
                    <Selo texto={STATUS_OS[o.status].rotulo} cor={STATUS_OS[o.status].cor} />
                  )}
                </td>
                <td className="p-3 text-right">
                  <MenuAcoes titulo={`OS ${o.numero} · ${o.cliente.nomeFantasia || o.cliente.nome}`} acoes={acoes(o)} />
                </td>
              </tr>
            ))}
            {!res.dados.length && (
              <tr>
                <td colSpan={9} className="p-6 text-center text-slate-500">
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
                <Botao type="button" disabled={listaMarcadas.length < 2 || clientesMarcados.size > 1} onClick={agruparMarcadas}>
                  Agrupar
                </Botao>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}

