'use client';

import { BarraSalvar } from '@/components/BarraSalvar';
import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Campo, Paginacao, Selecao, Selo } from '@/components/ui';
import { Dialogo } from '@/components/Dialogo';
import { copiarTexto, NAO_COPIOU } from '@/lib/copiar';
import { api, ErroApi, formatarMoeda, lerSessao } from '@/lib/api';
import { mensagemNota, resultadoEmail } from '@/lib/nfse';
import { NotaEmitida } from '@/components/NotaEmitida';
import { Estornar, textoEstorno } from '@/components/Estornar';

const dataBr = (d?: string | null) => (d ? new Date(d + 'T12:00').toLocaleDateString('pt-BR') : '');
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const somarDias = (d: string, n: number) => new Date(Date.parse(d + 'T12:00Z') + n * 864e5).toISOString().slice(0, 10);

const VAZIO = {
  pessoaId: '',
  descricao: '',
  categoria: '',
  valor: '',
  vencimento: '',
  parcelas: '1',
  modoValor: 'PARCELA',
  documento: '',
  codigoBarras: '',
  contaBancariaId: '',
  observacoes: '',
};
const ABAS = [
  { status: 'ABERTO', rotulo: 'Em aberto' },
  { status: 'VENCIDO', rotulo: 'Vencidas' },
  { status: 'PAGO', rotulo: 'Pagas' },
  { status: 'CANCELADO', rotulo: 'Canceladas' },
];

/** Textos que mudam entre contas a pagar e a receber. */
const TEXTOS = {
  PAGAR: { titulo: 'Contas a pagar', singular: 'conta a pagar', pessoa: 'Fornecedor', papel: 'fornecedor', acao: 'Pagar', feito: 'Pago', mes: 'Pago neste mês', conta: 'Pagar pela conta', registrado: 'Pagamento registrado.' },
  RECEBER: { titulo: 'Contas a receber', singular: 'conta a receber', pessoa: 'Cliente', papel: 'cliente', acao: 'Receber', feito: 'Recebido', mes: 'Recebido neste mês', conta: 'Receber na conta', registrado: 'Recebimento registrado.' },
};

/** Tela de contas a pagar ou a receber: tudo o que sai ou entra, com filtros, lançamento e baixa. */
export function Contas({ tipo }: { tipo: 'PAGAR' | 'RECEBER' }) {
  const T = TEXTOS[tipo];
  const receber = tipo === 'RECEBER';
  const pode = ['ADMIN', 'FINANCEIRO'].includes(lerSessao()?.usuario.perfil ?? '');
  const admin = lerSessao()?.usuario.perfil === 'ADMIN';
  const [status, setStatus] = useState('ABERTO');
  /** NFS-e recém-autorizada: aviso com imprimir, XML e cancelar. */
  const [notaEmitida, setNotaEmitida] = useState<any>(null);
  const [busca, setBusca] = useState('');
  const [categoria, setCategoria] = useState('');
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ dados: any[]; total: number; soma: string; porPagina: number }>({ dados: [], total: 0, soma: '0', porPagina: 50 });
  const [resumo, setResumo] = useState({ vencidas: '0', semana: '0', aberto: '0', pagoMes: '0' });
  const [fornecedores, setFornecedores] = useState<any[]>([]);
  const [contas, setContas] = useState<any[]>([]);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [form, setForm] = useState<any>(null);
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [pagando, setPagando] = useState<any>(null);
  const [cancelando, setCancelando] = useState<string | null>(null);
  /** Conta a receber sendo estornada (se veio de OS/pedido, estorna o documento inteiro). */
  const [estornando, setEstornando] = useState<string | null>(null);
  const [notaDe, setNotaDe] = useState<any>(null);
  /** Conta escolhida para enviar boleto e nota ao cliente. */
  const [enviarDe, setEnviarDe] = useState<any>(null);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [pessoaId, setPessoaId] = useState<string | null | undefined>(undefined);

  const carregar = () => {
    const q = new URLSearchParams({ tipo, status, pagina: String(pagina) });
    if (busca) q.set('busca', busca);
    if (categoria) q.set('categoria', categoria);
    if (pessoaId) q.set('pessoaId', pessoaId);
    api(`/lancamentos?${q}`).then(setRes);
    const h = hoje();
    const soma = (qs: string) => api(`/lancamentos?tipo=${tipo}&porPagina=1&${qs}`).then((r) => r.soma as string);
    Promise.all([
      soma('status=VENCIDO'),
      soma(`status=ABERTO&de=${h}&ate=${somarDias(h, 7)}`),
      soma('status=ABERTO'),
      api(`/lancamentos?tipo=${tipo}&status=PAGO&porPagina=200`).then((r) =>
        r.dados.filter((l: any) => l.pagoEm?.slice(0, 7) === h.slice(0, 7)).reduce((s: number, l: any) => s + Number(l.valorPago ?? l.valor), 0),
      ),
    ]).then(([vencidas, semana, aberto, pagoMes]) => setResumo({ vencidas, semana, aberto, pagoMes: String(pagoMes) }));
    api(`/lancamentos/categorias?tipo=${tipo}`).then(setCategorias);
  };
  useEffect(() => {
    if (pessoaId === undefined) return;
    const t = setTimeout(carregar, busca ? 300 : 0);
    return () => clearTimeout(t);
  }, [status, pagina, busca, categoria, pessoaId]);
  useEffect(() => {
    // Link vindo de outra tela (ex.: ficha do cliente): mostra só aquela pessoa.
    setPessoaId(new URLSearchParams(window.location.search).get('pessoaId'));
    api(`/pessoas?papel=${T.papel}&porPagina=100`).then((r) => setFornecedores(r.dados));
    api('/contas-bancarias').then((r) => setContas(r.filter((c: any) => c.ativo)));
  }, []);

  const set = (k: string, v: string) => setForm({ ...form, [k]: v });
  const nomeConta = (id?: string | null) => contas.find((c) => c.id === id)?.nome;
  const contaHomologacao = (id?: string | null) => contas.find((c) => c.id === id)?.ambiente !== 'producao';

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setCampos({});
    setAviso(null);
    setOcupado(true);
    try {
      const corpo: any = {
        descricao: form.descricao,
        categoria: form.categoria,
        valor: form.valor,
        vencimento: form.vencimento,
        documento: form.documento,
        codigoBarras: form.codigoBarras,
        contaBancariaId: form.contaBancariaId || null,
        observacoes: form.observacoes,
      };
      if (form.id) {
        await api(`/lancamentos/${form.id}`, { metodo: 'PATCH', corpo });
        setAviso({ tipo: 'ok', texto: 'Conta atualizada.' });
      } else {
        const r = await api('/lancamentos', { metodo: 'POST', corpo: { ...corpo, tipo, pessoaId: form.pessoaId, parcelas: form.parcelas, modoValor: form.modoValor } });
        setAviso({ tipo: 'ok', texto: r.parcelas.length > 1 ? `${r.parcelas.length} parcelas lançadas.` : 'Conta lançada.' });
      }
      setForm(null);
      carregar();
    } catch (e: any) {
      if (e instanceof ErroApi) setCampos(e.campos);
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  async function acao(fn: () => Promise<any>, sucesso: string | ((r: any) => string)) {
    setAviso(null);
    setOcupado(true);
    try {
      const r = await fn();
      // Emissão que o banco recusou volta 201 com status ERRO: mostra o motivo, não "emitido".
      setAviso(
        r?.status === 'ERRO' && r?.erro
          ? { tipo: 'erro', texto: `O banco não emitiu o boleto: ${r.erro}` }
          : { tipo: 'ok', texto: typeof sucesso === 'function' ? sucesso(r) : sucesso },
      );
      setPagando(null);
      setCancelando(null);
      carregar();
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  /** Abre o aviso da nota (imprimir, XML, enviar, cancelar). */
  async function abrirNota(id: string) {
    try {
      setNotaEmitida({ ...(await api(`/nfse/notas/${id}`)), jaExistia: true });
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    }
  }

  /** Envia ao cliente por e-mail: o boleto (com a nota junto, se houver) ou só a nota. */
  async function enviarEmail(l: any, oQue: 'boleto' | 'nota') {
    setEnviarDe(null);
    setAviso(null);
    setOcupado(true);
    try {
      const m =
        oQue === 'boleto'
          ? await api(`/lancamentos/${l.id}/enviar-email`, { metodo: 'POST', corpo: {} })
          : await api(`/nfse/notas/${l.nota.id}/email`, { metodo: 'POST', corpo: {} });
      setAviso(resultadoEmail(m, oQue === 'boleto' ? (l.nota?.status === 'EMITIDA' ? 'Boleto e NFS-e' : 'Boleto') : `NFS-e nº ${l.nota.numero}`));
      carregar();
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  /** Boleto pelo WhatsApp do cliente (API oficial da Meta; só cliente com autorização/opt-in). */
  async function enviarWhatsapp(l: any) {
    setEnviarDe(null);
    setAviso(null);
    setOcupado(true);
    try {
      await api(`/lancamentos/${l.id}/enviar-whatsapp`, { metodo: 'POST', corpo: {} });
      setAviso({ tipo: 'ok', texto: `Boleto enviado pelo WhatsApp para ${l.pessoa?.nome ?? 'o cliente'}.` });
      carregar();
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  /** NFS-e da conta: mostra o número autorizado ou o motivo da recusa do governo. */
  async function emitirNfse(id: string) {
    setAviso(null);
    setOcupado(true);
    try {
      const n = await api(`/nfse/lancamentos/${id}`, { metodo: 'POST' });
      if (n.status === 'EMITIDA') setNotaEmitida(n);
      else if (n.status === 'ERRO') setAviso({ tipo: 'erro', texto: mensagemNota(n) });
      else setAviso({ tipo: 'ok', texto: 'A nota foi enviada e está aguardando o governo. Confira em Fiscal › NFS-e.' });
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  const copiar = async (t: string, oque = 'Código de barras') =>
    setAviso((await copiarTexto(t)) ? { tipo: 'ok', texto: `Copiado: ${oque}.` } : { tipo: 'erro', texto: NAO_COPIOU });
  const parcelas = Number(form?.parcelas) || 1;

  return (
    <>
      {estornando && (
        <Estornar
          caminho={`/lancamentos/${estornando}`}
          aoFechar={() => setEstornando(null)}
          aoEstornar={(r) => {
            setEstornando(null);
            setAviso({ tipo: 'ok', texto: textoEstorno(r) });
            carregar();
          }}
        />
      )}
      {notaEmitida && (
        <NotaEmitida
          nota={notaEmitida}
          titulo={notaEmitida.jaExistia ? `NFS-e nº ${notaEmitida.numero}` : 'NFS-e emitida'}
          irParaLista={!notaEmitida.jaExistia}
          aoFechar={() => {
            setNotaEmitida(null);
            carregar();
          }}
        />
      )}
      <Cabecalho titulo={T.titulo}>
        {pode && !form && <Botao onClick={() => setForm({ ...VAZIO, contaBancariaId: contas.find((c) => c.padrao)?.id ?? '' })}>Nova conta</Botao>}
      </Cabecalho>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { rotulo: 'Vencidas', valor: resumo.vencidas, cor: Number(resumo.vencidas) > 0 ? 'text-red-700' : '' },
          { rotulo: 'Vencem em 7 dias', valor: resumo.semana, cor: '' },
          { rotulo: 'Total em aberto', valor: resumo.aberto, cor: '' },
          { rotulo: T.mes, valor: resumo.pagoMes, cor: 'text-green-700' },
        ].map((c) => (
          <div key={c.rotulo} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-sm text-slate-500">{c.rotulo}</div>
            <div className={`mt-1 text-lg font-bold md:text-xl ${c.cor}`}>{formatarMoeda(c.valor)}</div>
          </div>
        ))}
      </div>

      {aviso && (
        <div className="mb-4">
          <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>
        </div>
      )}

      {form && (
        <form onSubmit={salvar} className="mb-6 space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-medium">{form.id ? `Editar ${T.singular}` : `Nova ${T.singular}`}</h2>
          <div className="grid gap-4 md:grid-cols-4">
            {form.id ? (
              <div className="text-sm md:col-span-2">
                <span className="mb-1 block font-medium text-slate-700">{T.pessoa}</span>
                {form.pessoa?.nomeFantasia || form.pessoa?.nome}
              </div>
            ) : (
              <div className="md:col-span-2">
                <Selecao rotulo={T.pessoa} required value={form.pessoaId} onChange={(e) => set('pessoaId', e.target.value)}>
                  <option value="">Escolha…</option>
                  {fornecedores.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nomeFantasia || p.nome}
                    </option>
                  ))}
                </Selecao>
                <Link href={`/pessoas/novo?papel=${T.papel}`} className="mt-1 inline-block text-xs text-marca underline">
                  Cadastrar {T.pessoa.toLowerCase()}
                </Link>
              </div>
            )}
            <Campo className="md:col-span-2" rotulo="Descrição" required value={form.descricao} onChange={(e) => set('descricao', e.target.value)} erro={campos.descricao} />
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Categoria</span>
              <input
                list="categorias"
                value={form.categoria ?? ''}
                onChange={(e) => set('categoria', e.target.value)}
                placeholder={receber ? 'ex.: Serviços' : 'ex.: Aluguel'}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20"
              />
              <datalist id="categorias">
                {categorias.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <Campo
              rotulo={parcelas > 1 && form.modoValor === 'TOTAL' ? 'Valor total' : parcelas > 1 ? 'Valor de cada parcela' : 'Valor'}
              required
              inputMode="decimal"
              placeholder="0,00"
              value={form.valor}
              onChange={(e) => set('valor', e.target.value)}
              erro={campos.valor}
            />
            <Campo rotulo={parcelas > 1 ? '1º vencimento' : 'Vencimento'} type="date" required value={form.vencimento} onChange={(e) => set('vencimento', e.target.value)} erro={campos.vencimento} />
            {!form.id && <Campo rotulo="Parcelas (mensais)" type="number" min={1} max={60} value={form.parcelas} onChange={(e) => set('parcelas', e.target.value)} erro={campos.parcelas} />}
            {!form.id && parcelas > 1 && (
              <Selecao className="md:col-span-2" rotulo="O valor informado é" value={form.modoValor} onChange={(e) => set('modoValor', e.target.value)}>
                <option value="PARCELA">de cada parcela ({parcelas}x)</option>
                <option value="TOTAL">o total, dividido em {parcelas}x</option>
              </Selecao>
            )}
            <Campo rotulo="Nº do documento" placeholder="NF, fatura…" value={form.documento ?? ''} onChange={(e) => set('documento', e.target.value)} />
            {!receber && (
              <Campo className="md:col-span-2" rotulo="Código de barras do boleto" value={form.codigoBarras ?? ''} onChange={(e) => set('codigoBarras', e.target.value)} erro={campos.codigoBarras} />
            )}
            <Selecao rotulo={T.conta} value={form.contaBancariaId ?? ''} onChange={(e) => set('contaBancariaId', e.target.value)}>
              <option value="">Não definida</option>
              {contas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </Selecao>
            <Campo className="md:col-span-4" rotulo="Observações" value={form.observacoes ?? ''} onChange={(e) => set('observacoes', e.target.value)} />
          </div>
          <BarraSalvar embutida>
            <Botao type="button" variante="secundario" onClick={() => setForm(null)}>
              Cancelar
            </Botao>
            <Botao disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</Botao>
          </BarraSalvar>
        </form>
      )}

      <div className="-mx-4 mb-4 flex items-end gap-1 overflow-x-auto border-b border-slate-200 px-4 md:mx-0 md:gap-3 md:px-0">
        {ABAS.map((a) => (
          <button
            key={a.status}
            onClick={() => {
              setStatus(a.status);
              setPagina(1);
            }}
            className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm ${status === a.status ? 'border-marca font-semibold text-marca' : 'border-transparent text-slate-500 hover:text-slate-900'}`}
          >
            {a.rotulo}
          </button>
        ))}
      </div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex w-full flex-wrap gap-3 sm:w-auto">
          <input
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setPagina(1);
            }}
            placeholder={`Buscar ${T.pessoa.toLowerCase()}, descrição ou documento`}
            className="w-full rounded-lg border sm:w-72 border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-marca focus:ring-2 focus:ring-marca/20"
          />
          <select
            value={categoria}
            onChange={(e) => {
              setCategoria(e.target.value);
              setPagina(1);
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            aria-label="Categoria"
          >
            <option value="">Todas as categorias</option>
            {categorias.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
        <div className="text-sm text-slate-600">
          Total: <span className="font-semibold">{formatarMoeda(res.soma)}</span>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">{T.pessoa}</th>
              <th className="p-3">Descrição</th>
              <th className="p-3">Vencimento</th>
              <th className="p-3 text-right">Valor</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {res.dados.map((l) => {
              const vencido = l.status === 'ABERTO' && l.vencimento < hoje();
              return (
                <tr key={l.id} className="border-t align-top">
                  <td className="p-3">{l.pessoa.nomeFantasia || l.pessoa.nome}</td>
                  <td className="p-3">
                    {l.descricao}
                    <div className="mt-1 flex flex-wrap gap-2 text-xs text-slate-500">
                      {l.categoria && <Selo texto={l.categoria} />}
                      {l.documento && <span>{l.documento}</span>}
                      {receber && l.cobranca?.status === 'EMITIDA' && (
                        <>
                          <Selo texto={`Boleto ${nomeConta(l.contaBancariaId) ?? l.cobranca.provedor}`} cor="azul" />
                          {l.cobranca.linhaDigitavel && (
                            <button type="button" className="text-marca underline" onClick={() => copiar(l.cobranca.linhaDigitavel, 'Linha digitável')}>
                              Copiar boleto
                            </button>
                          )}
                          {l.cobranca.pixCopiaCola && (
                            <button type="button" className="text-marca underline" onClick={() => copiar(l.cobranca.pixCopiaCola, 'Pix copia e cola')}>
                              Copiar Pix
                            </button>
                          )}
                          {l.cobranca.urlPdf && (
                            <a className="text-marca underline" href={l.cobranca.urlPdf} target="_blank" rel="noopener noreferrer">
                              Ver boleto
                            </a>
                          )}
                          {pode && l.status === 'ABERTO' && l.cobranca.provedor === 'CORA' && (
                            <button
                              type="button"
                              className="text-marca underline"
                              disabled={ocupado}
                              onClick={() =>
                                acao(
                                  () => api(`/lancamentos/${l.id}/conferir-banco`, { metodo: 'POST' }),
                                  (r) =>
                                    r.situacao === 'PAGA'
                                      ? 'O banco confirmou o pagamento: baixa feita.'
                                      : r.situacao === 'CANCELADA'
                                        ? 'O boleto foi cancelado no banco.'
                                        : 'O banco diz que o boleto ainda está em aberto.',
                                )
                              }
                            >
                              Conferir no banco
                            </button>
                          )}
                          {admin && l.status === 'ABERTO' && l.cobranca.provedor === 'CORA' && contaHomologacao(l.contaBancariaId) && (
                            <button
                              type="button"
                              className="text-amber-700 underline"
                              disabled={ocupado}
                              onClick={() =>
                                acao(
                                  () => api(`/lancamentos/${l.id}/simular-pagamento`, { metodo: 'POST' }),
                                  'Pagamento simulado na Cora. O aviso do banco deve dar a baixa em instantes; se não der, use "Conferir no banco".',
                                )
                              }
                            >
                              Simular pagamento (teste)
                            </button>
                          )}
                        </>
                      )}
                      {receber && l.status === 'ABERTO' && l.cobranca?.status === 'ERRO' && (
                        <span className="text-red-700">Boleto não emitido: {l.cobranca.erro}</span>
                      )}
                      {!receber && l.codigoBarras && (
                        <button type="button" className="text-marca underline" onClick={() => copiar(l.codigoBarras)}>
                          Copiar código de barras
                        </button>
                      )}
                    </div>
                  </td>
                  <td className={`p-3 ${vencido ? 'font-medium text-red-700' : ''}`}>
                    {dataBr(l.vencimento)}
                    {l.status === 'PAGO' && (
                      <div className="text-xs text-green-700">
                        {T.feito.toLowerCase()} {dataBr(l.pagoEm)}
                        {nomeConta(l.contaBancariaId) && ` · ${nomeConta(l.contaBancariaId)}`}
                      </div>
                    )}
                  </td>
                  <td className="p-3 text-right">{formatarMoeda(l.valorPago ?? l.valor)}</td>
                  <td className="p-3">
                    {pode && l.status === 'ABERTO' && pagando?.id === l.id && (
                      <div className="flex flex-wrap items-end justify-end gap-2">
                        <Campo className="w-36" rotulo={`${T.feito} em`} type="date" value={pagando.pagoEm} onChange={(e) => setPagando({ ...pagando, pagoEm: e.target.value })} />
                        <Campo className="w-28" rotulo={`Valor ${T.feito.toLowerCase()}`} value={pagando.valorPago} onChange={(e) => setPagando({ ...pagando, valorPago: e.target.value })} />
                        <Selecao className="w-36" rotulo="Conta" value={pagando.contaBancariaId} onChange={(e) => setPagando({ ...pagando, contaBancariaId: e.target.value })}>
                          <option value="">—</option>
                          {contas.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nome}
                            </option>
                          ))}
                        </Selecao>
                        <Botao
                          disabled={ocupado}
                          onClick={() =>
                            acao(
                              () =>
                                api(`/lancamentos/${l.id}/baixa`, {
                                  metodo: 'POST',
                                  corpo: { pagoEm: pagando.pagoEm, valorPago: pagando.valorPago, contaBancariaId: pagando.contaBancariaId || null },
                                }),
                              T.registrado,
                            )
                          }
                        >
                          Confirmar
                        </Botao>
                        <Botao variante="secundario" onClick={() => setPagando(null)}>
                          Voltar
                        </Botao>
                      </div>
                    )}
                    {pode && l.status === 'ABERTO' && cancelando === l.id && (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <span className="text-xs text-slate-600">Cancelar esta conta?</span>
                        <Botao variante="perigo" disabled={ocupado} onClick={() => acao(() => api(`/lancamentos/${l.id}/cancelar`, { metodo: 'POST' }), 'Conta cancelada.')}>
                          Sim, cancelar
                        </Botao>
                        <Botao variante="secundario" onClick={() => setCancelando(null)}>
                          Voltar
                        </Botao>
                      </div>
                    )}
                    {receber && l.status === 'PAGO' && (l.nota || pode) && (
                      <div className="flex flex-wrap justify-end gap-3 text-sm">
                        {l.nota && <BotaoNota nota={l.nota} abrir={abrirNota} />}
                        {pode && (
                          <button className="text-red-700 underline" onClick={() => setEstornando(l.id)}>
                            Estornar
                          </button>
                        )}
                      </div>
                    )}
                    {receber && l.nota && l.status === 'CANCELADO' && (
                      <div className="flex justify-end text-sm">
                        <BotaoNota nota={l.nota} abrir={abrirNota} />
                      </div>
                    )}
                    {pode && l.status === 'ABERTO' && pagando?.id !== l.id && cancelando !== l.id && (
                      <div className="flex flex-wrap justify-end gap-3 text-sm">
                        <button className="font-medium text-green-700 underline" onClick={() => setPagando({ id: l.id, pagoEm: hoje(), valorPago: l.valor.replace('.', ','), contaBancariaId: l.contaBancariaId ?? '' })}>
                          {T.acao}
                        </button>
                        {receber && l.cobranca?.status !== 'EMITIDA' && (
                          <button
                            className="text-marca underline"
                            disabled={ocupado}
                            onClick={() => acao(() => api(`/lancamentos/${l.id}/cobrar`, { metodo: 'POST', corpo: {} }), 'Boleto emitido.')}
                          >
                            Emitir boleto
                          </button>
                        )}
                        {receber && !l.nota && (
                          <button className="text-marca underline" disabled={ocupado} onClick={() => setNotaDe(l)}>
                            Emitir nota fiscal
                          </button>
                        )}
                        {receber && l.nota && <BotaoNota nota={l.nota} abrir={abrirNota} />}
                        {receber && (l.cobranca?.status === 'EMITIDA' || l.nota?.status === 'EMITIDA') && (
                          <button className="text-marca underline" onClick={() => setEnviarDe(l)}>
                            Enviar
                          </button>
                        )}
                        <button className="text-marca underline" onClick={() => setForm({ ...VAZIO, ...l, valor: l.valor.replace('.', ',') })}>
                          Editar
                        </button>
                        {receber && (l.origem === 'OS' || l.origem === 'PEDIDO' || l.nota) ? (
                          <button className="text-red-700 underline" onClick={() => setEstornando(l.id)}>
                            Estornar
                          </button>
                        ) : (
                          <button className="text-red-700 underline" onClick={() => setCancelando(l.id)}>
                            Cancelar
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {!res.dados.length && (
              <tr>
                <td colSpan={5} className="p-6 text-center text-slate-500">
                  Nenhuma conta aqui.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pessoaId && (
        <p className="mt-3 text-sm text-slate-600">
          Mostrando só um {T.pessoa.toLowerCase()}.{' '}
          <button
            className="text-marca underline"
            onClick={() => {
              window.history.replaceState(null, '', window.location.pathname);
              setPessoaId(null);
              setPagina(1);
            }}
          >
            Ver todos
          </button>
        </p>
      )}
      <Paginacao pagina={pagina} total={res.total} porPagina={res.porPagina} ir={setPagina} />
      {enviarDe && (
        <Dialogo titulo="Enviar para o cliente" aoFechar={() => setEnviarDe(null)}>
          <p className="mb-3 text-sm text-slate-600">
            {enviarDe.pessoa?.nome} · {enviarDe.descricao} · {formatarMoeda(enviarDe.valor)}
          </p>
          <div className="grid gap-2">
            {enviarDe.cobranca?.status === 'EMITIDA' && (
              <Botao className="py-3 text-left" disabled={ocupado} onClick={() => enviarEmail(enviarDe, 'boleto')}>
                E-mail: boleto{enviarDe.nota?.status === 'EMITIDA' ? ' e nota fiscal (com o XML)' : ''}
              </Botao>
            )}
            {enviarDe.nota?.status === 'EMITIDA' && (
              <Botao variante={enviarDe.cobranca?.status === 'EMITIDA' ? 'secundario' : 'primario'} className="py-3 text-left" disabled={ocupado} onClick={() => enviarEmail(enviarDe, 'nota')}>
                E-mail: só a nota fiscal nº {enviarDe.nota.numero}
              </Botao>
            )}
            {enviarDe.cobranca?.status === 'EMITIDA' && (
              <Botao variante="secundario" className="py-3 text-left" disabled={ocupado} onClick={() => enviarWhatsapp(enviarDe)}>
                WhatsApp: boleto e Pix
              </Botao>
            )}
            <p className="text-xs text-slate-500">
              O e-mail vai para o endereço de cobrança do cadastro do cliente. O WhatsApp vai para o número do cadastro, só se o cliente autorizou receber mensagens.
            </p>
            <Botao variante="secundario" className="mt-2" onClick={() => setEnviarDe(null)}>
              Voltar
            </Botao>
          </div>
        </Dialogo>
      )}
      {notaDe && (
        <Dialogo titulo="Emitir nota fiscal" aoFechar={() => setNotaDe(null)}>
          <p className="mb-3 text-sm text-slate-600">
            {notaDe.descricao} · {formatarMoeda(notaDe.valor)}
          </p>
          <div className="grid gap-2">
            <Botao
              disabled={ocupado}
              className="py-3 text-left"
              onClick={() => {
                const id = notaDe.id;
                setNotaDe(null);
                emitirNfse(id);
              }}
            >
              NFS-e (nota de serviço)
            </Botao>
            <Botao variante="secundario" disabled className="py-3 text-left">
              NF-e (produtos), em breve
            </Botao>
            <Botao variante="secundario" disabled className="py-3 text-left">
              NFC-e (consumidor), em breve
            </Botao>
            <Botao variante="secundario" className="mt-2" onClick={() => setNotaDe(null)}>
              Voltar
            </Botao>
          </div>
        </Dialogo>
      )}
    </>
  );
}

/** "NFS-e nº X" na conta a receber: abre o aviso da nota; pendente leva à lista de notas. */
function BotaoNota({ nota, abrir }: { nota: { id: string; numero: string | null; status: string }; abrir: (id: string) => void }) {
  if (nota.status === 'PENDENTE')
    return (
      <a href="/fiscal/nfse" className="text-amber-700 underline">
        NFS-e aguardando o governo
      </a>
    );
  return (
    <button className="inline-flex items-center gap-1 font-medium text-emerald-700 underline" onClick={() => abrir(nota.id)}>
      ✓ NFS-e nº {nota.numero}
    </button>
  );
}
