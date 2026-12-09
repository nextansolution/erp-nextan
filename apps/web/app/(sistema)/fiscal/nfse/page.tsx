'use client';

import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, FileText, Plus, Printer, RefreshCw, Settings, XCircle } from 'lucide-react';
import { BarraSalvar } from '@/components/BarraSalvar';
import { Dialogo } from '@/components/Dialogo';
import { EscolherCliente } from '@/components/EscolherCliente';
import { Aviso, Botao, Cabecalho, Caixa, Campo, Paginacao, Selecao, Selo } from '@/components/ui';
import { api, ErroApi, formatarMoeda, lerSessao, somenteDigitos } from '@/lib/api';
import { NotaEmitida } from '@/components/NotaEmitida';
import { CLASSE_DESTAQUE, lerDestaque, rolarAte } from '@/lib/destaque';
import { baixarXmlNota, mensagemNota } from '@/lib/nfse';

type Teste = { ok: boolean; etapas: { nome: string; ok: boolean; detalhe: string }[] };

const SITUACAO: Record<string, { texto: string; cor: 'verde' | 'vermelho' | 'cinza' | 'azul' }> = {
  EMITIDA: { texto: 'Autorizada', cor: 'verde' },
  PENDENTE: { texto: 'Aguardando o governo', cor: 'azul' },
  ERRO: { texto: 'Recusada', cor: 'vermelho' },
  CANCELADA: { texto: 'Cancelada', cor: 'cinza' },
};

const dataHora = (d?: string | null) => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-');

/** Lê o arquivo do certificado (.pfx) e devolve o conteúdo em base64. */
const lerArquivoBase64 = (f: File) =>
  new Promise<string>((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => falha(new Error('Não consegui ler o arquivo'));
    r.readAsDataURL(f);
  });

/**
 * Nota avulsa (cliente, serviço, descrição e valor, sem conta a receber nem contrato) ou, vindo da
 * OS, a nota da OS já preenchida para o usuário revisar antes de emitir.
 */
function NovaNota({ fechar, emitida, os }: { fechar: () => void; emitida: (n: any) => void; os?: any }) {
  const [f, setF] = useState({
    pessoaId: os?.cliente?.id ?? '',
    itemId: '',
    descricao: os?.descricao ?? '',
    valor: os ? String(os.valor).replace('.', ',') : '',
    codigoTributacao: os?.codigoTributacao ?? '',
  });
  const [servicos, setServicos] = useState<any[]>([]);
  const [erro, setErro] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);
  useEffect(() => {
    api('/itens?porPagina=100&tipo=SERVICO')
      .then((r) => setServicos((r.dados ?? []).filter((i: any) => i.tipo === 'SERVICO' && i.ativo !== false)))
      .catch(() => undefined);
  }, []);

  function escolherServico(id: string) {
    const it = servicos.find((s) => s.id === id);
    setF((x) => ({ ...x, itemId: id, descricao: x.descricao || it?.descricao || '', valor: x.valor || (it ? String(Number(it.preco)).replace('.', ',') : '') }));
  }

  async function emitir(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setCampos({});
    if (!f.pessoaId) return setErro('Escolha o cliente.');
    setEnviando(true);
    try {
      const n = os
        ? await api(`/nfse/os/${os.osId}`, { metodo: 'POST', corpo: { descricao: f.descricao, valor: f.valor, codigoTributacao: f.codigoTributacao || null } })
        : await api('/nfse/notas', { metodo: 'POST', corpo: { pessoaId: f.pessoaId, descricao: f.descricao, valor: f.valor, itemId: f.itemId || null } });
      emitida(n);
    } catch (e: any) {
      if (e instanceof ErroApi) setCampos(e.campos);
      setErro(e.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={emitir} className="mb-4 grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 md:grid-cols-4">
      <h2 className="font-medium md:col-span-4">{os ? `NFS-e da OS ${os.numeroOs}` : 'Nova NFS-e avulsa'}</h2>
      {os ? (
        <>
          <div className="text-sm md:col-span-2">
            <span className="mb-1 block font-medium text-slate-700">Cliente</span>
            <span className="block rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">{os.cliente?.nome}</span>
          </div>
          <Campo
            rotulo="Código de tributação nacional"
            className="md:col-span-2"
            placeholder="Vazio = padrão da empresa"
            value={f.codigoTributacao}
            erro={campos.codigoTributacao}
            onChange={(e) => setF({ ...f, codigoTributacao: e.target.value })}
          />
          <p className="text-xs text-slate-500 md:col-span-4">Já preenchida com os serviços da OS (sem os produtos, que vão na NF-e). Revise e ajuste o que precisar antes de emitir.</p>
        </>
      ) : (
        <>
          <EscolherCliente className="md:col-span-2" valor={f.pessoaId} aoEscolher={(p) => setF({ ...f, pessoaId: p?.id ?? '' })} />
          <Selecao rotulo="Serviço do cadastro (opcional)" className="md:col-span-2" value={f.itemId} onChange={(e) => escolherServico(e.target.value)}>
            <option value="">Usar o código padrão da empresa</option>
            {servicos.map((s) => (
              <option key={s.id} value={s.id}>
                {s.descricao}
                {s.codigoServico ? ` (${s.codigoServico})` : ''}
              </option>
            ))}
          </Selecao>
        </>
      )}
      <label className="block text-sm md:col-span-3">
        <span className="mb-1 block font-medium text-slate-700">Descrição do serviço (sai na nota)</span>
        <textarea
          required
          rows={3}
          maxLength={2000}
          className={`w-full rounded-lg border px-3 py-2 ${campos.descricao ? 'border-red-400' : 'border-slate-300'}`}
          value={f.descricao}
          onChange={(e) => setF({ ...f, descricao: e.target.value })}
        />
        {campos.descricao && <span className="mt-1 block text-xs text-red-600">{campos.descricao}</span>}
      </label>
      <Campo rotulo="Valor (R$)" inputMode="decimal" required placeholder="0,00" value={f.valor} erro={campos.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />
      <div className="md:col-span-4">
        <Aviso>{erro}</Aviso>
      </div>
      <div className="md:col-span-4">
        <BarraSalvar embutida>
          <Botao type="button" variante="secundario" onClick={fechar}>
            Voltar
          </Botao>
          <Botao disabled={enviando}>{enviando ? 'Emitindo...' : 'Emitir NFS-e'}</Botao>
        </BarraSalvar>
      </div>
    </form>
  );
}

/** Lista de notas emitidas, com atualizar, cancelar e baixar o XML. */
function Notas({ podeEmitir, os }: { podeEmitir: boolean; os?: any }) {
  const [res, setRes] = useState<{ dados: any[]; total: number; porPagina: number }>({ dados: [], total: 0, porPagina: 50 });
  const [pagina, setPagina] = useState(1);
  const [busca, setBusca] = useState('');
  // Situações marcadas no filtro; o padrão é ver só as que valem (autorizadas e aguardando).
  const [situacoes, setSituacoes] = useState<string[]>(['EMITIDA', 'PENDENTE']);
  const status = situacoes.join(',');
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [cancelando, setCancelando] = useState<any>(null);
  const [motivo, setMotivo] = useState({ codigoMotivo: '9', motivo: '' });
  const [ocupado, setOcupado] = useState<string | null>(null);
  // Vindo da OS (Abrir tela de emissão), a nota da OS já abre preenchida.
  const [nova, setNova] = useState(!!os && !os.notaExistente && podeEmitir);

  const carregar = useCallback(() => {
    const q = new URLSearchParams({ pagina: String(pagina), ...(busca ? { busca } : {}), ...(status ? { status } : {}) });
    api(`/nfse/notas?${q}`).then(setRes).catch((e) => setErro(e.message));
  }, [pagina, busca, status]);
  useEffect(carregar, [carregar]);

  async function acao(id: string, fn: () => Promise<any>, msg: string) {
    setErro('');
    setOk('');
    setOcupado(id);
    try {
      const n = await fn();
      setOk(n?.status === 'ERRO' || n?.status === 'EMITIDA' ? '' : msg);
      if (n?.status === 'ERRO') setErro(mensagemNota(n));
      if (n?.status === 'EMITIDA') {
        setDestaque(n.id);
        setEmitida(n);
      }
      carregar();
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(null);
    }
  }

  const baixarXml = (n: any) => baixarXmlNota(n).catch((e) => setErro(e.message));

  // Vindo do aviso de nota emitida: destaca a nota e, se pedido, já abre o cancelamento.
  const [destaque, setDestaque] = useState<string | null>(null);
  const [emitida, setEmitida] = useState<any>(null);
  useEffect(() => {
    const querCancelar = new URLSearchParams(window.location.search).get('cancelar') === '1';
    const d = lerDestaque();
    if (!d) return;
    setDestaque(d.id);
    if (querCancelar)
      api(`/nfse/notas/${d.id}`)
        .then((n) => abrirCancelamento(n))
        .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (destaque && res.dados.some((n) => n.id === destaque)) rolarAte(destaque);
  }, [destaque, res]);

  function abrirCancelamento(n: any) {
    setMotivo({ codigoMotivo: '9', motivo: '' });
    setCancelando(n);
  }

  async function cancelar(e: FormEvent) {
    e.preventDefault();
    const n = cancelando;
    setCancelando(null);
    await acao(n.id, () => api(`/nfse/notas/${n.id}/cancelar`, { metodo: 'POST', corpo: motivo }), `Nota ${n.numero ?? ''} cancelada.`);
  }

  return (
    <>
      {podeEmitir && !nova && (
        <div className="mb-4 flex justify-end">
          <Botao className="inline-flex w-full items-center justify-center gap-2 md:w-auto" onClick={() => setNova(true)}>
            <Plus className="h-4 w-4" /> Nova NFS-e
          </Botao>
        </div>
      )}
      {nova && (
        <NovaNota
          os={os && !os.notaExistente ? os : undefined}
          fechar={() => setNova(false)}
          emitida={(n) => {
            setNova(false);
            if (n.status === 'EMITIDA') {
              setDestaque(n.id);
              setEmitida(n);
            } else if (n.status === 'ERRO') setErro(mensagemNota(n));
            else setOk('A nota foi enviada e está aguardando o governo. Use "Atualizar" na lista.');
            carregar();
          }}
        />
      )}
      <div className="mb-4 grid gap-2">
        <input
          placeholder="Buscar por cliente, descrição ou número"
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setPagina(1);
          }}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-500">Mostrar:</span>
          {[
            ['EMITIDA', 'Autorizadas'],
            ['PENDENTE', 'Aguardando o governo'],
            ['ERRO', 'Recusadas'],
            ['CANCELADA', 'Canceladas'],
          ].map(([v, rotulo]) => {
            const marcada = situacoes.includes(v);
            return (
              <label key={v} className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 ${marcada ? 'border-marca bg-marca-clara text-marca' : 'border-slate-300 bg-white text-slate-600'}`}>
                <input
                  type="checkbox"
                  className="accent-[#66419b]"
                  checked={marcada}
                  onChange={() => {
                    setSituacoes((x) => (marcada ? x.filter((y) => y !== v) : [...x, v]));
                    setPagina(1);
                  }}
                />
                {rotulo}
              </label>
            );
          })}
        </div>
      </div>
      <div className="space-y-2">
        <Aviso>{erro}</Aviso>
        <Aviso tipo="ok">{ok}</Aviso>
      </div>
      <div className="mt-2 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Nº</th>
              <th className="p-3">Cliente</th>
              <th className="p-3">Descrição</th>
              <th className="p-3 text-right">Valor</th>
              <th className="p-3">Situação</th>
              <th className="p-3">Ações</th>
            </tr>
          </thead>
          <tbody>
            {res.dados.map((n) => (
              <tr key={n.id} data-doc={n.id} className={`border-t align-top ${destaque === n.id ? CLASSE_DESTAQUE : ''}`}>
                <td className="p-3">
                  {n.status === 'EMITIDA' ? (
                    <button className="font-medium text-marca underline" title="Imprimir, baixar, enviar ou cancelar" onClick={() => setEmitida({ ...n, jaExistia: true })}>
                      {n.numero}
                    </button>
                  ) : (
                    <div className="font-medium">{n.numero ?? `DPS ${n.numeroDps}`}</div>
                  )}
                  <div className="text-xs text-slate-500">{dataHora(n.emitidaEm ?? n.criadoEm)}</div>
                  {n.ambiente !== 'producao' && <div className="text-xs text-amber-700">teste, sem valor fiscal</div>}
                </td>
                <td className="p-3">{n.cliente.nome}</td>
                <td className="p-3">
                  {n.documento && <div className="text-xs font-medium text-slate-500">{n.documento.split(' · ').slice(0, -1).join(' · ') || n.documento}</div>}
                  <div>{n.descricao}</div>
                  {n.erro && <div className={`mt-1 text-xs ${n.status === 'ERRO' ? 'text-red-700' : 'text-slate-500'}`}>{n.erro}</div>}
                  {n.chaveAcesso && <div className="mt-1 break-all font-mono text-[11px] text-slate-500">{n.chaveAcesso}</div>}
                </td>
                <td className="p-3 text-right">{formatarMoeda(n.valor)}</td>
                <td className="whitespace-nowrap p-3">
                  <Selo texto={SITUACAO[n.status].texto} cor={SITUACAO[n.status].cor} />
                </td>
                <td className="p-3">
                  <div className="flex flex-wrap gap-3 text-sm">
                    {(n.status === 'EMITIDA' || (n.status === 'CANCELADA' && n.chaveAcesso)) && (
                      <button className="inline-flex items-center gap-1 text-marca underline" onClick={() => window.open(`/imprimir/nfse/${n.id}`, '_blank')}>
                        <Printer className="h-4 w-4" /> Imprimir
                      </button>
                    )}
                    {n.status === 'EMITIDA' && (
                      <button className="inline-flex items-center gap-1 text-marca underline" onClick={() => baixarXml(n)}>
                        <Download className="h-4 w-4" /> XML
                      </button>
                    )}
                    {podeEmitir && n.status === 'PENDENTE' && (
                      <button
                        className="inline-flex items-center gap-1 text-marca underline disabled:opacity-50"
                        disabled={ocupado === n.id}
                        onClick={() => acao(n.id, () => api(`/nfse/notas/${n.id}/atualizar`, { metodo: 'POST' }), 'Situação atualizada.')}
                      >
                        <RefreshCw className="h-4 w-4" /> Atualizar
                      </button>
                    )}
                    {podeEmitir && n.status === 'ERRO' && (n.lancamentoId || n.osId) && (
                      <button
                        className="inline-flex items-center gap-1 text-marca underline disabled:opacity-50"
                        disabled={ocupado === n.id}
                        onClick={() => acao(n.id, () => api(n.lancamentoId ? `/nfse/lancamentos/${n.lancamentoId}` : `/nfse/os/${n.osId}`, { metodo: 'POST', corpo: {} }), 'Nota emitida.')}
                      >
                        <RefreshCw className="h-4 w-4" /> Emitir de novo
                      </button>
                    )}
                    {podeEmitir && (n.status === 'EMITIDA' || n.status === 'ERRO') && (
                      <button
                        className="text-red-700 underline"
                        onClick={() => abrirCancelamento(n)}
                      >
                        {n.status === 'ERRO' ? 'Descartar' : 'Cancelar'}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {!res.dados.length && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-slate-500">
                  Nenhuma nota ainda. Elas aparecem aqui quando o boleto de um contrato com NFS-e é emitido, quando você emite por Contas a receber ou pelo botão Nova NFS-e.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Paginacao pagina={pagina} total={res.total} porPagina={res.porPagina} ir={setPagina} />

      {emitida && (
        <NotaEmitida
          nota={emitida}
          titulo={emitida.jaExistia ? `NFS-e nº ${emitida.numero}` : 'NFS-e emitida'}
          aoFechar={() => setEmitida(null)}
          aoCancelar={() => abrirCancelamento(emitida)}
        />
      )}
      {cancelando && (
        <Dialogo titulo={cancelando.status === 'ERRO' ? 'Descartar nota recusada' : `Cancelar a NFS-e ${cancelando.numero}`} aoFechar={() => setCancelando(null)}>
          <form onSubmit={cancelar} className="space-y-3">
            {cancelando.status === 'EMITIDA' && (
              <>
                <p className="text-sm text-slate-600">O cancelamento vai para o governo e não tem volta. Confira se é a nota certa.</p>
                <Selecao rotulo="Motivo" value={motivo.codigoMotivo} onChange={(e) => setMotivo({ ...motivo, codigoMotivo: e.target.value })}>
                  <option value="1">Erro na emissão</option>
                  <option value="2">Serviço não prestado</option>
                  <option value="9">Outros</option>
                </Selecao>
              </>
            )}
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-slate-700">Explique o motivo</span>
              <textarea
                required
                minLength={15}
                maxLength={255}
                rows={3}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
                value={motivo.motivo}
                onChange={(e) => setMotivo({ ...motivo, motivo: e.target.value })}
              />
            </label>
            <div className="flex gap-2 [&>button]:flex-1 md:[&>button]:flex-none">
              <Botao type="button" variante="secundario" onClick={() => setCancelando(null)}>
                Voltar
              </Botao>
              <Botao variante="perigo">{cancelando.status === 'ERRO' ? 'Descartar' : 'Cancelar a nota'}</Botao>
            </div>
          </form>
        </Dialogo>
      )}
    </>
  );
}

/** Dados fiscais da empresa e o certificado A1. Só o administrador altera. */
function Configuracao({ admin, mudou }: { admin: boolean; mudou: () => void }) {
  const [c, setC] = useState<any>(null);
  const [f, setF] = useState<any>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [teste, setTeste] = useState<Teste | 'testando' | null>(null);

  const carregar = () =>
    api('/nfse/config').then((r) => {
      setC(r);
      setF({
        ambiente: r.ambiente ?? 'homologacao',
        codigoMunicipio: r.codigoMunicipio ?? '',
        cidade: r.cidade ?? '',
        uf: r.uf ?? '',
        inscricaoMunicipal: r.inscricaoMunicipal ?? '',
        opcaoSimples: r.opcaoSimples ?? '3',
        regimeApuracaoSimples: r.regimeApuracaoSimples ?? '1',
        regimeEspecial: r.regimeEspecial ?? '0',
        codigoTributacao: r.codigoTributacao ?? '',
        codigoNbs: r.codigoNbs ?? '',
        aliquotaIss: r.aliquotaIss ?? '',
        percentualTributosSimples: r.percentualTributosSimples ?? '',
        issRetido: r.issRetido ?? false,
        serie: r.serie ?? '1',
      });
    });
  useEffect(() => {
    carregar();
  }, []);

  async function municipioPeloCnpj() {
    setErro('');
    try {
      const e = await api('/empresa');
      const d = await api(`/consultas/cnpj/${somenteDigitos(e.cnpj)}`);
      if (!d.codigoIbge) return setErro('A consulta do CNPJ não trouxe o código do município. Digite o código IBGE (7 números).');
      setF((x: any) => ({ ...x, codigoMunicipio: d.codigoIbge, cidade: d.cidade ?? x.cidade, uf: d.uf ?? x.uf }));
    } catch (e: any) {
      setErro(e.message);
    }
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setOk('');
    try {
      if (f.ambiente === 'producao' && c.ambiente !== 'producao' && !confirm('Em produção as notas valem de verdade e vão para a prefeitura. Continuar?')) return;
      const corpo: any = { ...f };
      if (arquivo) {
        if (!senha) return setErro('Informe a senha do certificado.');
        corpo.certificado = { pfx: await lerArquivoBase64(arquivo), senha };
      }
      await api('/nfse/config', { metodo: 'PUT', corpo });
      setArquivo(null);
      setSenha('');
      setTeste(null);
      setOk('Configuração salva.');
      await carregar();
      mudou();
    } catch (e: any) {
      setErro(e.message);
    }
  }

  async function testar() {
    setTeste('testando');
    try {
      setTeste(await api('/nfse/config/testar', { metodo: 'POST' }));
    } catch (e: any) {
      setTeste(null);
      setErro(e.message);
    }
  }

  if (!f) return null;
  return (
    <form onSubmit={salvar} className="space-y-4">
      {c.pendencias?.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <div className="font-medium">Para começar a emitir falta:</div>
          <ul className="mt-1 list-disc pl-5">
            {c.pendencias.map((p: string) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 md:grid-cols-2">
        <h2 className="font-medium md:col-span-2">Certificado digital A1</h2>
        {c.certificado ? (
          <div className="rounded-lg bg-green-50 p-3 text-sm text-green-900 md:col-span-2">
            <div className="font-medium">{c.certificado.titular}</div>
            <div>
              {c.certificado.documento && `CNPJ ${c.certificado.documento} · `}válido até {new Date(c.certificado.validoAte).toLocaleDateString('pt-BR')}
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-600 md:col-span-2">
            É o arquivo .pfx (ou .p12) do e-CNPJ A1 da empresa, o mesmo que o contador usa. Ele fica guardado com criptografia e nunca é mostrado de volta.
          </p>
        )}
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-slate-700">{c.certificado ? 'Trocar o certificado' : 'Arquivo do certificado'}</span>
          <input type="file" accept=".pfx,.p12" disabled={!admin} className="w-full min-w-0 text-sm" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
        </label>
        <Campo rotulo="Senha do certificado" type="password" autoComplete="off" disabled={!admin || !arquivo} value={senha} onChange={(e) => setSenha(e.target.value)} />
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 md:grid-cols-4">
        <h2 className="font-medium md:col-span-4">Dados fiscais da empresa</h2>
        <Campo rotulo="Município (código IBGE)" inputMode="numeric" maxLength={7} required value={f.codigoMunicipio} onChange={(e) => setF({ ...f, codigoMunicipio: somenteDigitos(e.target.value) })} />
        <Campo rotulo="Cidade" value={f.cidade} onChange={(e) => setF({ ...f, cidade: e.target.value })} />
        <Campo rotulo="UF" maxLength={2} value={f.uf} onChange={(e) => setF({ ...f, uf: e.target.value.toUpperCase() })} />
        <div className="flex items-end">
          <Botao type="button" variante="secundario" className="w-full" onClick={municipioPeloCnpj}>
            Preencher pelo CNPJ
          </Botao>
        </div>
        <div>
          <Campo rotulo="Inscrição municipal (opcional)" maxLength={15} value={f.inscricaoMunicipal} onChange={(e) => setF({ ...f, inscricaoMunicipal: e.target.value })} />
          <p className="mt-1 text-xs text-slate-500">Deixe em branco. Só preencha se a prefeitura pedir: na maioria das cidades o governo recusa a nota com a inscrição (erro E0120).</p>
        </div>
        <Selecao rotulo="Regime" value={f.opcaoSimples} onChange={(e) => setF({ ...f, opcaoSimples: e.target.value })}>
          <option value="3">Simples Nacional (ME/EPP)</option>
          <option value="2">MEI</option>
          <option value="1">Não é do Simples (Lucro Presumido/Real)</option>
        </Selecao>
        {f.opcaoSimples === '3' && (
          <Selecao rotulo="Como o ISS é pago" value={f.regimeApuracaoSimples} onChange={(e) => setF({ ...f, regimeApuracaoSimples: e.target.value })}>
            <option value="1">Tudo pelo Simples (DAS)</option>
            <option value="2">Federais pelo Simples, ISS por fora</option>
            <option value="3">Tudo por fora do Simples</option>
          </Selecao>
        )}
        <Selecao rotulo="Regime especial (prefeitura)" value={f.regimeEspecial} onChange={(e) => setF({ ...f, regimeEspecial: e.target.value })}>
          <option value="0">Nenhum</option>
          <option value="1">Ato cooperado</option>
          <option value="2">Estimativa</option>
          <option value="3">Microempresa municipal</option>
          <option value="4">Notário ou registrador</option>
          <option value="5">Profissional autônomo</option>
          <option value="6">Sociedade de profissionais</option>
          <option value="9">Outros</option>
        </Selecao>
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 md:grid-cols-4">
        <h2 className="font-medium md:col-span-4">Serviço e impostos</h2>
        <Campo
          rotulo="Código de tributação nacional"
          placeholder="Ex.: 01.07.01"
          required
          value={f.codigoTributacao}
          onChange={(e) => setF({ ...f, codigoTributacao: e.target.value })}
        />
        <Campo rotulo="Código NBS (opcional)" placeholder="9 números" value={f.codigoNbs} onChange={(e) => setF({ ...f, codigoNbs: e.target.value })} />
        <Campo rotulo="Alíquota do ISS % (opcional)" inputMode="decimal" placeholder="a prefeitura calcula" value={f.aliquotaIss} onChange={(e) => setF({ ...f, aliquotaIss: e.target.value })} />
        {f.opcaoSimples !== '2' && (
          <div>
            <Campo
              rotulo={f.opcaoSimples === '3' ? 'Tributos aproximados % (opcional)' : 'Tributos federais aproximados %'}
              inputMode="decimal"
              required={f.opcaoSimples === '1'}
              placeholder={f.opcaoSimples === '3' ? 'Em branco = 6' : 'Ex.: 13,45'}
              value={f.percentualTributosSimples}
              onChange={(e) => setF({ ...f, percentualTributosSimples: e.target.value })}
            />
            <p className="mt-1 text-xs text-slate-500">
              {f.opcaoSimples === '3'
                ? 'Pode deixar em branco: a nota usa 6%, a alíquota inicial do Simples para serviços. É só informativo para o cliente e não muda o imposto. Se o contador passar a alíquota efetiva do DAS, coloque aqui.'
                : 'Obrigatório: soma aproximada de PIS, COFINS, IR, CSLL e INSS. O ISS vai pela alíquota.'}
            </p>
          </div>
        )}
        <p className="text-xs text-slate-500 md:col-span-4">
          O código de tributação nacional (6 números) diz qual serviço está sendo prestado; o contador sabe qual é o da empresa. Ele vale para todas as notas. Um serviço do cadastro de
          Produtos e serviços pode ter o seu próprio no campo &quot;Código do serviço&quot;: aí a nota do contrato usa o dele.
        </p>
        <div className="md:col-span-2">
          <Caixa rotulo="ISS retido pelo cliente" marcado={f.issRetido} onChange={(v) => setF({ ...f, issRetido: v })} />
        </div>
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6 md:grid-cols-4">
        <h2 className="font-medium md:col-span-4">Emissão</h2>
        <Selecao rotulo="Ambiente" value={f.ambiente} onChange={(e) => setF({ ...f, ambiente: e.target.value })}>
          <option value="homologacao">Testes (sem valor fiscal)</option>
          <option value="producao">Produção (nota de verdade)</option>
        </Selecao>
        <Campo rotulo="Série" inputMode="numeric" maxLength={5} value={f.serie} onChange={(e) => setF({ ...f, serie: somenteDigitos(e.target.value) })} />
        <p className="text-xs text-slate-500 md:col-span-2 md:self-end">
          Quais contratos emitem a nota junto com o boleto você escolhe no cadastro de cada contrato, em &quot;Nota fiscal com o boleto&quot;. Para uma nota fora do contrato, use &quot;Nova
          NFS-e&quot; na aba Notas emitidas ou &quot;Emitir nota fiscal&quot; em Contas a receber.
        </p>
      </section>

      <Aviso>{erro}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>
      {teste && teste !== 'testando' && (
        <ul className={`space-y-1 rounded-lg p-3 text-sm ${teste.ok ? 'bg-green-50' : 'bg-red-50'}`}>
          {teste.etapas.map((e) => (
            <li key={e.nome} className="flex gap-2">
              {e.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-700" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />}
              <span>
                <span className="font-medium">{e.nome}:</span> {e.detalhe}
              </span>
            </li>
          ))}
        </ul>
      )}
      {admin && (
        <BarraSalvar>
          <Botao type="button" variante="secundario" disabled={teste === 'testando' || !c.configurada} onClick={testar}>
            {teste === 'testando' ? 'Testando...' : 'Testar conexão'}
          </Botao>
          <Botao>Salvar</Botao>
        </BarraSalvar>
      )}
    </form>
  );
}

/** Menu Fiscal › NFS-e: notas emitidas pelo padrão nacional e a configuração. */
export default function Nfse() {
  const [aba, setAba] = useState<'notas' | 'config'>('notas');
  const [perfil, setPerfil] = useState<string>('');
  /** Dados da nota da OS, quando a tela foi aberta pela OS (Ações › Emitir NFS-e › Abrir tela de emissão). */
  const [os, setOs] = useState<any>(null);
  const [erroOs, setErroOs] = useState('');
  const [chave, setChave] = useState(0);

  useEffect(() => {
    setPerfil(lerSessao()?.usuario.perfil ?? '');
    const q = new URLSearchParams(window.location.search);
    if (q.get('aba') === 'config') setAba('config');
    const idOs = q.get('os');
    if (idOs)
      api(`/nfse/os/${idOs}`)
        .then(setOs)
        .catch((e) => setErroOs(e.message));
    // Sem configuração ainda: abre direto na configuração.
    api('/nfse/config')
      .then((c) => !c.configurada && setAba('config'))
      .catch(() => undefined);
  }, []);

  const aba_ = (id: 'notas' | 'config', rotulo: string, Icone: typeof FileText) => (
    <button
      type="button"
      onClick={() => setAba(id)}
      className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium ${aba === id ? 'border-marca text-marca' : 'border-transparent text-slate-500'}`}
    >
      <Icone className="h-4 w-4" /> {rotulo}
    </button>
  );

  return (
    <>
      <Cabecalho titulo="NFS-e" />
      {erroOs && <Aviso>{erroOs}</Aviso>}
      {os?.notaExistente && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          A{' '}
          <Link href={`/os/${os.osId}`} className="font-medium underline">
            OS {os.numeroOs}
          </Link>{' '}
          já tem NFS-e{os.notaExistente.numero ? ` nº ${os.notaExistente.numero}` : ''} ({os.notaExistente.status === 'EMITIDA' ? 'autorizada' : 'aguardando o governo'}). Para emitir outra,
          cancele a atual na lista abaixo.
        </div>
      )}
      <div className="mb-4 flex gap-2 border-b border-slate-200">
        {aba_('notas', 'Notas emitidas', FileText)}
        {aba_('config', 'Configuração', Settings)}
      </div>
      {aba === 'notas' ? <Notas key={`${chave}-${os?.osId ?? ''}`} os={os} podeEmitir={perfil === 'ADMIN' || perfil === 'FINANCEIRO'} /> : <Configuracao admin={perfil === 'ADMIN'} mudou={() => setChave((k) => k + 1)} />}
    </>
  );
}
