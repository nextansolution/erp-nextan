'use client';

import { BarraSalvar } from '@/components/BarraSalvar';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { EditorItens, ItemLinha, LINHA_VAZIA, num, totalItens } from '@/components/EditorItens';
import { EscolherCliente } from '@/components/EscolherCliente';
import { EditorDatas, EscolherPagamento } from '@/components/EscolherPagamento';
import { datasDoMeio, MeioPagamento } from '@/lib/pagamento';
import { FotosOs } from '@/components/FotosOs';
import { EmailsDaOs } from '@/components/EmailsDaOs';
import { EnviarOsEmail } from '@/components/EnviarOsEmail';
import { useModulos } from '@/lib/modulos';
import { mensagemNota } from '@/lib/nfse';
import { Estornar, textoEstorno } from '@/components/Estornar';
import { CampoTexto, ordenarCampos, SELO_EQUIPE } from '@/components/CampoTexto';
import { ListaArrastavel } from '@/components/ListaArrastavel';
import { Aviso, Botao, Cabecalho, Campo, Selecao, Selo } from '@/components/ui';
import { urlComDestaque } from '@/lib/destaque';
import { api, ErroApi, formatarMoeda, lerSessao } from '@/lib/api';
import { CampoObservacao, garantiaAte, PRIORIDADE, STATUS_OS } from '@/lib/os';

const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const paraLinha = (i: any): ItemLinha => ({
  itemId: i.itemId,
  tipo: i.tipo,
  descricao: i.descricao,
  quantidade: Number(i.quantidade).toLocaleString('pt-BR'),
  valorUnitario: Number(i.valorUnitario).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
  }),
});

const dataBr = (d?: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00' : d).toLocaleDateString('pt-BR') : '');

/** Botões de mudança de status conforme a situação atual. */
const ACOES: Record<string, { para: string; rotulo: string; variante?: 'secundario' | 'perigo' }[]> = {
  ABERTA: [
    { para: 'EM_ANDAMENTO', rotulo: 'Iniciar atendimento' },
    { para: 'AGUARDANDO', rotulo: 'Aguardando', variante: 'secundario' },
    { para: 'CONCLUIDA', rotulo: 'Concluir', variante: 'secundario' },
    { para: 'CANCELADA', rotulo: 'Cancelar OS', variante: 'perigo' },
  ],
  EM_ANDAMENTO: [
    { para: 'CONCLUIDA', rotulo: 'Concluir' },
    { para: 'AGUARDANDO', rotulo: 'Aguardando', variante: 'secundario' },
    { para: 'CANCELADA', rotulo: 'Cancelar OS', variante: 'perigo' },
  ],
  AGUARDANDO: [
    { para: 'EM_ANDAMENTO', rotulo: 'Retomar' },
    { para: 'CONCLUIDA', rotulo: 'Concluir', variante: 'secundario' },
    { para: 'CANCELADA', rotulo: 'Cancelar OS', variante: 'perigo' },
  ],
  CONCLUIDA: [{ para: 'EM_ANDAMENTO', rotulo: 'Reabrir', variante: 'secundario' }],
};

export default function FormOs() {
  const { id } = useParams<{ id: string }>();
  const novo = id === 'novo';
  const router = useRouter();
  const perfil = lerSessao()?.usuario.perfil ?? 'LEITURA';
  const pode = perfil !== 'LEITURA';
  const financeiro = perfil === 'ADMIN' || perfil === 'FINANCEIRO';
  const { ligado } = useModulos();

  const [f, setF] = useState<any>({
    clienteId: '',
    contratoId: '',
    orcamento: false,
    prioridade: 'NORMAL',
    dataAbertura: hoje(),
    solicitacao: '',
    solucao: '',
    tecnicoId: '',
    previsao: '',
    condicaoPagamento: '',
    meioPagamentoId: '',
    vencimentos: null as string[] | null,
    garantiaDias: '',
    equipamento: '',
    observacoesExtras: {},
    desconto: '0,00',
    observacoes: '',
  });
  const [servicos, setServicos] = useState<ItemLinha[]>([]);
  const [produtos, setProdutos] = useState<ItemLinha[]>([]);
  const [empresa, setEmpresa] = useState<any>(null);
  const [os, setOs] = useState<any>(null);
  const [contratos, setContratos] = useState<any[]>([]);
  const [tecnicos, setTecnicos] = useState<any[]>([]);
  const [contas, setContas] = useState<any[]>([]);
  const [fat, setFat] = useState<any>(null);
  const [meios, setMeios] = useState<MeioPagamento[]>([]);
  /** Datas que o faturamento sugere: as do meio (contando de hoje), as do calendário ou hoje. */
  const datasSugeridas = (o: any, lista = meios): string[] => {
    const m = lista.find((x) => x.id === o.meioPagamentoId);
    return m ? datasDoMeio(m.dias) : o.vencimentos?.length ? o.vencimentos : [hoje()];
  };
  /**
   * Faturamento novo. Com meio no boleto (ou vindo de "Faturar, emitir e enviar tudo"), já vem marcado
   * emitir a NFS-e e abrir o e-mail com tudo junto.
   */
  const novoFaturamento = (o: any, lista = meios, tudo = false) => {
    const boleto = lista.find((x) => x.id === o.meioPagamentoId)?.forma === 'BOLETO';
    return {
      vencimentos: datasSugeridas(o, lista),
      contaBancariaId: '',
      emitirCobranca: true,
      emitirNfse: (tudo || boleto) && ligado('nfse') && Number(o.totalServicos) > 0,
      enviarEmail: tudo || boleto,
    };
  };
  /** E-mail aberto logo depois do faturamento, com o resumo do que foi feito. */
  const [emailDepois, setEmailDepois] = useState<string | null>(null);
  const [confirmarStatus, setConfirmarStatus] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{
    tipo: 'erro' | 'ok';
    texto: string;
  } | null>(null);
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  /** Nova OS vinda do Agrupar: as OS que ela junta (só viram "Agrupada" quando esta for salva). */
  const [agrupa, setAgrupa] = useState<{ ids: string[]; numeros: number[]; fotos: number; cliente: string } | null>(null);
  const [confirmarDesagrupar, setConfirmarDesagrupar] = useState(false);
  const [estornando, setEstornando] = useState(false);

  const aplicar = (o: any) => {
    setOs(o);
    setF({
      clienteId: o.clienteId,
      contratoId: o.contratoId ?? '',
      orcamento: !!o.orcamento,
      prioridade: o.prioridade,
      dataAbertura: o.dataAbertura,
      solicitacao: o.solicitacao,
      solucao: o.solucao ?? '',
      tecnicoId: o.tecnicoId ?? '',
      previsao: o.previsao ?? '',
      condicaoPagamento: o.condicaoPagamento ?? '',
      meioPagamentoId: o.meioPagamentoId ?? '',
      vencimentos: o.vencimentos ?? null,
      garantiaDias: o.garantiaDias ?? '',
      equipamento: o.equipamento ?? '',
      observacoesExtras: o.observacoesExtras ?? {},
      desconto: Number(o.desconto).toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
      }),
      observacoes: o.observacoes ?? '',
    });
    setServicos(o.itens.filter((i: any) => i.tipo !== 'PRODUTO').map(paraLinha));
    setProdutos(o.itens.filter((i: any) => i.tipo === 'PRODUTO').map(paraLinha));
  };
  const recarregar = () => api(`/ordens-servico/${id}`).then((o) => setOs((x: any) => ({ ...x, anexos: o.anexos })));

  useEffect(() => {
    api('/ordens-servico/tecnicos').then(setTecnicos);
    api('/contas-bancarias').then((r) => setContas(r.filter((c: any) => c.ativo)));
    const pMeios = api('/meios-pagamento').then((l: MeioPagamento[]) => {
      setMeios(l);
      return l;
    });
    const pEmpresa = api('/empresa').then((e) => {
      setEmpresa(e);
      return e;
    });
    if (!novo)
      api(`/ordens-servico/${id}`).then((o) => {
        aplicar(o);
        // Veio do botão Ações > Faturar da lista: já abre o faturamento.
        if (new URLSearchParams(window.location.search).get('faturar') && o.status === 'CONCLUIDA' && financeiro)
          pMeios.then((l) => setFat(novoFaturamento(o, l, !!new URLSearchParams(window.location.search).get('tudo'))));
      });
    else if (new URLSearchParams(window.location.search).get('agrupar')) {
      const ids = new URLSearchParams(window.location.search).get('agrupar')!.split(',');
      api('/ordens-servico/agrupar/previa', { metodo: 'POST', corpo: { ids } })
        .then(async (p) => {
          const cli = await api(`/pessoas/${p.clienteId}`);
          setAgrupa({ ids: p.agrupa.map((o: any) => o.id), numeros: p.agrupa.map((o: any) => o.numero), fotos: p.fotos, cliente: cli.nomeFantasia || cli.nome });
          setF((x: any) => ({
            ...x,
            clienteId: p.clienteId,
            contratoId: p.contratoId ?? '',
            orcamento: !!p.orcamento,
            prioridade: p.prioridade,
            solicitacao: p.solicitacao,
            solucao: p.solucao ?? '',
            tecnicoId: p.tecnicoId ?? '',
            previsao: p.previsao ?? '',
            condicaoPagamento: p.condicaoPagamento ?? '',
            meioPagamentoId: p.meioPagamentoId ?? '',
            garantiaDias: p.garantiaDias ?? '',
            equipamento: p.equipamento ?? '',
            observacoesExtras: p.observacoesExtras ?? {},
            desconto: Number(p.desconto).toLocaleString('pt-BR', { minimumFractionDigits: 2 }),
            observacoes: p.observacoes ?? '',
          }));
          setServicos(p.itens.filter((i: any) => i.tipo !== 'PRODUTO').map(paraLinha));
          setProdutos(p.itens.filter((i: any) => i.tipo === 'PRODUTO').map(paraLinha));
        })
        .catch((e) => setAviso({ tipo: 'erro', texto: e.message }));
    } else
      pEmpresa.then((e) =>
        setF((x: any) => ({
          ...x,
          tecnicoId: lerSessao()?.usuario.id ?? '',
          garantiaDias: e.garantiaPadraoDias ?? '',
        })),
      );
  }, [id, novo]);

  useEffect(() => {
    if (f.clienteId) api(`/contratos?clienteId=${f.clienteId}&status=ATIVO`).then((r) => setContratos(r.dados));
    else setContratos([]);
  }, [f.clienteId]);

  const travado = !!os && ['FATURADA', 'CANCELADA', 'AGRUPADA'].includes(os.status);
  const informatica = empresa?.segmento === 'INFORMATICA';
  const camposObs: CampoObservacao[] = (empresa?.camposObservacao ?? []).filter((c: CampoObservacao) => c.emOs);
  const admin = perfil === 'ADMIN';
  // Campos de texto da OS, na ordem que a empresa arrastou.
  const camposTexto = ordenarCampos(
    [
      ...(informatica
        ? [
            {
              id: 'equipamento',
              rotulo: 'Equipamentos',
              placeholder: 'Ex.: Notebook Dell Inspiron 15, nº de série 7HX2KQ3, com carregador',
              linhas: 3,
              valor: f.equipamento,
              aoMudar: (v: string) => set('equipamento', v),
            },
          ]
        : []),
      {
        id: 'solicitacao',
        rotulo: informatica ? 'Problema relatado' : 'Solicitação do cliente',
        placeholder: informatica ? 'O que o cliente disse que está acontecendo' : 'O que o cliente pediu',
        linhas: 4,
        valor: f.solicitacao,
        aoMudar: (v: string) => set('solicitacao', v),
      },
      {
        id: 'solucao',
        rotulo: informatica ? 'Laudo técnico' : 'Serviço realizado',
        placeholder: informatica ? 'O que o técnico encontrou e o que foi feito' : 'O que foi feito',
        linhas: 4,
        valor: f.solucao,
        aoMudar: (v: string) => set('solucao', v),
      },
      ...camposObs.map((c) => ({
        id: c.id,
        rotulo: c.rotulo,
        placeholder: undefined,
        linhas: 2,
        soEquipe: !c.imprimir,
        valor: f.observacoesExtras[c.id] ?? '',
        aoMudar: (v: string) => set('observacoesExtras', { ...f.observacoesExtras, [c.id]: v }),
      })),
    ] as {
      id: string;
      rotulo: string;
      placeholder?: string;
      linhas: number;
      soEquipe?: boolean;
      valor: string;
      aoMudar: (v: string) => void;
    }[],
    empresa?.ordemCamposOs,
  );
  /** Guarda a nova ordem para a empresa toda (só o administrador arrasta). */
  async function salvarOrdem(novos: { id: string }[]) {
    const ordemCamposOs = novos.map((c) => c.id);
    setEmpresa((e: any) => ({ ...e, ordemCamposOs }));
    try {
      await api('/empresa', { metodo: 'PATCH', corpo: { ordemCamposOs } });
    } catch (e: any) {
      setAviso({
        tipo: 'erro',
        texto: `Não deu para salvar a ordem: ${e.message}`,
      });
    }
  }
  const totalServicos = totalItens(servicos);
  const totalProdutos = totalItens(produtos);
  const total = totalServicos + totalProdutos - num(f.desconto);
  const fimGarantia = garantiaAte(f.garantiaDias === '' ? null : Number(f.garantiaDias), os?.concluidaEm ?? (f.previsao || null));
  const set = (k: string, v: any) => setF({ ...f, [k]: v });

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setAviso(null);
    setCampos({});
    setOcupado(true);
    try {
      const corpo: any = {
        contratoId: f.contratoId || null,
        orcamento: f.orcamento,
        prioridade: f.prioridade,
        dataAbertura: f.dataAbertura || hoje(),
        solicitacao: f.solicitacao,
        solucao: f.solucao,
        tecnicoId: f.tecnicoId || null,
        previsao: f.previsao || null,
        condicaoPagamento: f.condicaoPagamento,
        meioPagamentoId: f.meioPagamentoId || null,
        vencimentos: f.meioPagamentoId ? null : f.vencimentos,
        garantiaDias: f.garantiaDias === '' ? null : Number(f.garantiaDias),
        equipamento: f.equipamento,
        observacoesExtras: f.observacoesExtras,
        desconto: f.desconto || '0',
        observacoes: f.observacoes,
        itens: [...servicos.map((i) => ({ ...i, tipo: 'SERVICO' })), ...produtos.map((i) => ({ ...i, tipo: 'PRODUTO' }))].filter((i) => i.descricao.trim()),
      };
      if (novo) {
        const o = await api('/ordens-servico', {
          metodo: 'POST',
          corpo: { ...corpo, clienteId: f.clienteId, ...(agrupa ? { agruparIds: agrupa.ids } : {}) },
        });
        router.push(urlComDestaque('/os', o));
      } else {
        const o = await api(`/ordens-servico/${id}`, { metodo: 'PATCH', corpo });
        router.push(urlComDestaque('/os', o));
      }
    } catch (e: any) {
      if (e instanceof ErroApi) setCampos(e.campos);
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  async function mudarStatus(status: string) {
    setAviso(null);
    setOcupado(true);
    try {
      aplicar(
        await api(`/ordens-servico/${id}/status`, {
          metodo: 'POST',
          corpo: { status },
        }),
      );
      setConfirmarStatus(null);
      setAviso({
        tipo: 'ok',
        texto: `OS ${STATUS_OS[status].rotulo.toLowerCase()}.`,
      });
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  async function faturar() {
    setAviso(null);
    setOcupado(true);
    try {
      const { emitirNfse, enviarEmail, ...corpo } = fat;
      const r = await api(`/ordens-servico/${id}/faturar`, {
        metodo: 'POST',
        corpo: { ...corpo, contaBancariaId: fat.contaBancariaId || null },
      });
      aplicar(r);
      setFat(null);
      const erros = r.cobrancas.filter((c: any) => c.status !== 'EMITIDA').length;
      const partes = [`OS faturada em ${r.faturamento.length}x.`];
      if (r.cobrancas.length) partes.push(erros ? `${erros} boleto(s) com erro: veja em Cobranças.` : r.cobrancas.length === 1 ? 'Boleto emitido.' : `${r.cobrancas.length} boletos emitidos.`);
      let falhou = !!erros;
      // A nota sai depois do faturamento: se o governo recusar, a OS continua faturada e o resto segue.
      if (emitirNfse) {
        try {
          const n = await api<any>(`/nfse/os/${id}`, { metodo: 'POST', corpo: {} });
          if (n.status === 'EMITIDA') partes.push(`NFS-e${n.numero ? ` nº ${n.numero}` : ''} emitida.`);
          else if (n.status === 'PENDENTE') partes.push('NFS-e enviada; o governo ainda não respondeu (confira em Fiscal › NFS-e).');
          else {
            falhou = true;
            partes.push(`NFS-e não emitida: ${mensagemNota(n)}`);
          }
        } catch (e: any) {
          falhou = true;
          partes.push(`NFS-e não emitida: ${e.message}`);
        }
      }
      if (enviarEmail) setEmailDepois(partes.join(' '));
      else setAviso({ tipo: falhou ? 'erro' : 'ok', texto: partes.join(' ') });
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  async function desagrupar() {
    setAviso(null);
    setOcupado(true);
    try {
      await api(`/ordens-servico/${id}/desagrupar`, { metodo: 'POST' });
      router.push('/os');
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
      setConfirmarDesagrupar(false);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <form onSubmit={salvar} className="space-y-6">
      <Cabecalho titulo={novo ? (f.orcamento ? 'Novo orçamento' : 'Nova ordem de serviço') : `${f.orcamento ? 'Orçamento' : 'OS'} ${os?.numero ?? ''}`}>
        <Botao type="button" variante="secundario" onClick={() => router.push('/os')}>
          Voltar
        </Botao>
        {!novo && (
          <Botao type="button" variante="secundario" onClick={() => window.open(`/imprimir/os/${id}`, '_blank')}>
            Imprimir
          </Botao>
        )}
      </Cabecalho>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      {estornando && (
        <Estornar
          caminho={`/ordens-servico/${id}`}
          aoFechar={() => setEstornando(false)}
          aoEstornar={async (r) => {
            setEstornando(false);
            aplicar(await api(`/ordens-servico/${id}`));
            setAviso({ tipo: 'ok', texto: textoEstorno(r) });
          }}
        />
      )}
      {agrupa && (
        <section className="rounded-xl border border-marca/30 bg-marca-clara p-4 text-sm text-slate-700">
          <p className="font-semibold text-marca">Agrupando as OS {agrupa.numeros.join(', ')}</p>
          <p className="mt-1">
            Revise a OS nova abaixo e clique em <b>Salvar</b>. Só depois de salvar as OS {agrupa.numeros.join(', ')} ficam como "Agrupada"
            {agrupa.fotos > 0 ? ` e as ${agrupa.fotos} foto(s) delas são copiadas para esta` : ''}. Se voltar sem salvar, nada muda.
          </p>
        </section>
      )}

      {os && (
        <section className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <Selo texto={STATUS_OS[os.status].rotulo} cor={STATUS_OS[os.status].cor} />
          <span className="text-sm text-slate-500">
            OS de {dataBr(os.dataAbertura)}
            {os.concluidaEm && ` · concluída em ${dataBr(os.concluidaEm)}`}
          </span>
          {os.agrupadaNa && (
            <span className="text-sm text-slate-700">
              Agrupada na{' '}
              <Link href={`/os/${os.agrupadaNa.id}`} className="font-medium text-marca underline">
                OS {os.agrupadaNa.numero}
              </Link>
            </span>
          )}
          {os.agrupadas?.length > 0 && (
            <span className="text-sm text-slate-700">
              Junta as OS{' '}
              {os.agrupadas.map((a: any, i: number) => (
                <span key={a.id}>
                  {i > 0 && ', '}
                  <Link href={`/os/${a.id}`} className="font-medium text-marca underline">
                    {a.numero}
                  </Link>
                </span>
              ))}
            </span>
          )}
          {pode && os.agrupadas?.length > 0 && !['FATURADA', 'CANCELADA'].includes(os.status) && (
            <span className="flex flex-wrap items-center gap-2">
              {confirmarDesagrupar ? (
                <>
                  <span className="text-sm text-slate-700">As OS {os.agrupadas.map((a: any) => a.numero).join(', ')} voltam como estavam e esta OS é cancelada. Confirma?</span>
                  <Botao type="button" variante="perigo" disabled={ocupado} onClick={desagrupar}>
                    Sim, desfazer
                  </Botao>
                  <Botao type="button" variante="secundario" onClick={() => setConfirmarDesagrupar(false)}>
                    Voltar
                  </Botao>
                </>
              ) : (
                <Botao type="button" variante="secundario" onClick={() => setConfirmarDesagrupar(true)}>
                  Desfazer agrupamento
                </Botao>
              )}
            </span>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            {pode &&
              !confirmarStatus &&
              (ACOES[os.status] ?? []).map((a) => (
                <Botao key={a.para} type="button" variante={a.variante} disabled={ocupado} onClick={() => (a.para === 'CANCELADA' ? setConfirmarStatus(a.para) : mudarStatus(a.para))}>
                  {a.rotulo}
                </Botao>
              ))}
            {confirmarStatus && (
              <>
                <span className="self-center text-sm text-slate-700">Cancelar esta OS? Não dá para desfazer.</span>
                <Botao type="button" variante="perigo" disabled={ocupado} onClick={() => mudarStatus(confirmarStatus)}>
                  Sim, cancelar
                </Botao>
                <Botao type="button" variante="secundario" onClick={() => setConfirmarStatus(null)}>
                  Voltar
                </Botao>
              </>
            )}
            {financeiro && os.status === 'FATURADA' && os.faturamento?.some((l: any) => l.status !== 'CANCELADO') && (
              <Botao type="button" variante="perigo" disabled={ocupado} onClick={() => setEstornando(true)} title="Desfaz o financeiro, os boletos e a NFS-e; a OS volta para concluída">
                Estornar
              </Botao>
            )}
            {financeiro && os.status === 'CONCLUIDA' && !fat && (
              <Botao
                type="button"
                onClick={() => setFat(novoFaturamento(os))}
              >
                Faturar {formatarMoeda(os.total)}
              </Botao>
            )}
          </div>
        </section>
      )}

      {emailDepois && os && (
        <EnviarOsEmail
          os={os}
          topo={<Aviso tipo={/não emitida|com erro/.test(emailDepois) ? 'erro' : 'ok'}>{emailDepois}</Aviso>}
          aoFechar={() => setEmailDepois(null)}
          aoEnviar={(texto) => {
            setEmailDepois(null);
            setAviso({ tipo: 'ok', texto });
          }}
        />
      )}
      {fat && (
        <section className="space-y-4 rounded-xl border border-marca/30 bg-marca-clara p-6">
          <h2 className="font-medium">
            Faturar OS {os.numero}: {formatarMoeda(os.total)}
          </h2>
          <EditorDatas datas={fat.vencimentos} total={Number(os.total)} aoMudar={(d) => setFat({ ...fat, vencimentos: d })} />
          <div className="grid gap-4 md:grid-cols-4">
            <Selecao rotulo="Banco de cobrança" value={fat.contaBancariaId} onChange={(e) => setFat({ ...fat, contaBancariaId: e.target.value })}>
              <option value="">Padrão (do cliente ou da empresa)</option>
              {contas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </Selecao>
            <label className="flex items-end gap-2 pb-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-marca" checked={fat.emitirCobranca} onChange={(e) => setFat({ ...fat, emitirCobranca: e.target.checked })} />
              Emitir boleto/Pix agora
            </label>
          </div>
          <fieldset className="space-y-2 rounded-lg border border-marca/20 bg-white/60 p-3 text-sm">
            <legend className="px-1 font-medium text-slate-700">Depois de faturar</legend>
            {ligado('nfse') && Number(os.totalServicos) > 0 && (
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-marca" checked={fat.emitirNfse} onChange={(e) => setFat({ ...fat, emitirNfse: e.target.checked })} />
                <span>Emitir a NFS-e dos serviços ({formatarMoeda(os.totalServicos)})</span>
              </label>
            )}
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-marca" checked={fat.enviarEmail} onChange={(e) => setFat({ ...fat, enviarEmail: e.target.checked })} />
              <span>
                Enviar tudo por e-mail ao cliente: OS, boletos e nota. Abre a janela do e-mail para você escolher os documentos e conferir antes de sair.
              </span>
            </label>
          </fieldset>
          <div className="flex gap-2">
            <Botao type="button" disabled={ocupado} onClick={faturar}>
              {ocupado ? 'Faturando…' : fat.emitirNfse || fat.enviarEmail ? 'Faturar e continuar' : 'Confirmar faturamento'}
            </Botao>
            <Botao type="button" variante="secundario" onClick={() => setFat(null)}>
              Voltar
            </Botao>
          </div>
        </section>
      )}

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 md:grid-cols-4">
        <label
          className={`flex items-start gap-3 rounded-lg border p-3 text-sm md:col-span-4 ${f.orcamento ? 'border-amber-300 bg-amber-50' : 'border-slate-200'} ${travado ? 'opacity-60' : 'cursor-pointer'}`}
        >
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-marca" disabled={travado} checked={f.orcamento} onChange={(e) => set('orcamento', e.target.checked)} />
          <span>
            <span className="font-medium text-slate-800">É orçamento</span>
            <span className="block text-xs text-slate-500">
              O cliente ainda não aprovou. Sai impresso e no e-mail como &quot;Orçamento&quot;. Quando ele aprovar, é só desmarcar.
            </span>
          </span>
        </label>
        {novo && agrupa ? (
          <div className="text-sm md:col-span-2">
            <span className="mb-1 block font-medium text-slate-700">Cliente</span>
            {agrupa.cliente}
          </div>
        ) : novo ? (
          <EscolherCliente className="md:col-span-2" valor={f.clienteId} aoEscolher={(p) => setF({ ...f, clienteId: p?.id ?? '', contratoId: '' })} />
        ) : (
          <div className="text-sm md:col-span-2">
            <span className="mb-1 block font-medium text-slate-700">Cliente</span>
            {os?.cliente?.nomeFantasia || os?.cliente?.nome}
          </div>
        )}
        <Selecao rotulo="Contrato (opcional)" className="md:col-span-2" disabled={travado} value={f.contratoId} onChange={(e) => set('contratoId', e.target.value)}>
          <option value="">Sem contrato</option>
          {contratos.map((c) => (
            <option key={c.id} value={c.id}>
              Contrato {c.numero} · {c.descricao}
            </option>
          ))}
        </Selecao>
        <Campo rotulo="Data da OS" type="date" required disabled={travado} value={f.dataAbertura} onChange={(e) => set('dataAbertura', e.target.value)} erro={campos.dataAbertura} />
        <Campo rotulo="Data de entrega" type="date" disabled={travado} value={f.previsao} onChange={(e) => set('previsao', e.target.value)} erro={campos.previsao} />
        <Selecao rotulo="Prioridade" disabled={travado} value={f.prioridade} onChange={(e) => set('prioridade', e.target.value)}>
          {Object.entries(PRIORIDADE).map(([v, r]) => (
            <option key={v} value={v}>
              {r}
            </option>
          ))}
        </Selecao>
        <Selecao rotulo="Técnico" disabled={travado} value={f.tecnicoId} onChange={(e) => set('tecnicoId', e.target.value)}>
          <option value="">Ninguém ainda</option>
          {tecnicos.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nome}
            </option>
          ))}
        </Selecao>
      </section>

      <ListaArrastavel className="space-y-4 md:space-y-6" itens={camposTexto} chave={(c) => c.id} habilitado={admin} aoMudar={salvarOrdem}>
        {(c, alca) => (
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
            <CampoTexto
              rotulo={c.rotulo}
              placeholder={c.placeholder}
              linhas={c.linhas}
              required={c.id === 'solicitacao'}
              disabled={travado}
              selo={c.soEquipe ? SELO_EQUIPE : undefined}
              alca={alca}
              valor={c.valor}
              aoMudar={c.aoMudar}
              erro={campos[c.id]}
            />
          </section>
        )}
      </ListaArrastavel>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-3 font-medium">Serviços</h2>
        <EditorItens tipo="SERVICO" itens={servicos} onChange={setServicos} travado={travado || !pode} />
        <h2 className="mb-3 mt-6 border-t pt-4 font-medium">Produtos e peças</h2>
        <EditorItens tipo="PRODUTO" itens={produtos} onChange={setProdutos} travado={travado || !pode} />
        {!servicos.length && !produtos.length && <p className="mt-2 text-sm text-slate-500">Sem itens: a OS fica sem valor (ex.: atendimento coberto pelo contrato).</p>}
        <div className="mt-6 ml-auto max-w-xs space-y-2 border-t pt-4 text-sm">
          <div className="flex justify-between">
            <span>Serviços</span>
            <span>{formatarMoeda(totalServicos)}</span>
          </div>
          <div className="flex justify-between">
            <span>Produtos</span>
            <span>{formatarMoeda(totalProdutos)}</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span>Desconto</span>
            <Campo rotulo="Desconto" classeRotulo="sr-only" className="w-32" inputMode="decimal" disabled={travado} value={f.desconto} onChange={(e) => set('desconto', e.target.value)} erro={campos.desconto} />
          </div>
          <div className="flex justify-between text-base font-semibold">
            <span>Total</span>
            <span>{formatarMoeda(total)}</span>
          </div>
        </div>
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 md:grid-cols-2">
        <h2 className="font-medium md:col-span-2">Pagamento e garantia</h2>
        <div>
          <EscolherPagamento
            referencia={os ? `OS${os.numero}` : undefined}
            meios={meios}
            meioId={f.meioPagamentoId}
            vencimentos={f.vencimentos}
            texto={f.condicaoPagamento}
            total={total}
            travado={travado}
            admin={admin}
            aoMudar={(v) => setF({ ...f, ...v })}
          />
        </div>
        <div>
          <Campo
            rotulo="Garantia (dias)"
            type="number"
            min={0}
            max={3650}
            inputMode="numeric"
            placeholder="Ex.: 90"
            disabled={travado}
            value={f.garantiaDias}
            onChange={(e) => set('garantiaDias', e.target.value)}
            erro={campos.garantiaDias}
          />
          <p className="mt-1 text-xs text-slate-500">{fimGarantia ? `Garantia até ${fimGarantia} (contando da entrega).` : 'Conta a partir da entrega.'}</p>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-3 font-medium">Fotos</h2>
        {novo ? <p className="text-sm text-slate-500">Salve a OS para anexar fotos.</p> : os && <FotosOs osId={id} anexos={os.anexos ?? []} podeAlterar={pode} aoMudar={recarregar} />}
      </section>

      {!novo && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <h2 className="mb-3 font-medium">E-mails enviados</h2>
          <EmailsDaOs osId={id} />
        </section>
      )}

      {!novo && os?.faturamento?.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="mb-3 font-medium">Faturamento</h2>
          <table className="w-full text-sm">
            <tbody>
              {os.faturamento.map((l: any) => (
                <tr key={l.id} className="border-t">
                  <td className="py-2">{l.descricao}</td>
                  <td className="py-2">vence {dataBr(l.vencimento)}</td>
                  <td className="py-2 text-right">{formatarMoeda(l.valor)}</td>
                  <td className="py-2 text-right">
                    <Selo texto={l.status} cor={l.status === 'PAGO' ? 'verde' : l.status === 'CANCELADO' ? 'cinza' : 'azul'} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 sm:p-6">
        <CampoTexto rotulo="Observação interna" dica="Só a equipe vê. Não aparece na impressão nem para o cliente." linhas={3} disabled={travado} valor={f.observacoes} aoMudar={(v) => set('observacoes', v)} />
      </section>

      {pode && !travado && (
        <BarraSalvar
          resumo={
            <>
              Total <strong className="text-base">{formatarMoeda(total)}</strong>
            </>
          }
        >
          <Botao type="button" variante="secundario" onClick={() => router.push('/os')}>
            Voltar
          </Botao>
          <Botao disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</Botao>
        </BarraSalvar>
      )}
    </form>
  );
}
