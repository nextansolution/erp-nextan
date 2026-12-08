'use client';

import Link from 'next/link';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, FileText, RefreshCw, Settings, XCircle } from 'lucide-react';
import { BarraSalvar } from '@/components/BarraSalvar';
import { Dialogo } from '@/components/Dialogo';
import { Aviso, Botao, Cabecalho, Caixa, Campo, Paginacao, Selecao, Selo } from '@/components/ui';
import { api, formatarMoeda, lerSessao, somenteDigitos } from '@/lib/api';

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

/** Lista de notas emitidas, com atualizar, cancelar e baixar o XML. */
function Notas({ podeEmitir }: { podeEmitir: boolean }) {
  const [res, setRes] = useState<{ dados: any[]; total: number; porPagina: number }>({ dados: [], total: 0, porPagina: 50 });
  const [pagina, setPagina] = useState(1);
  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState('');
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [cancelando, setCancelando] = useState<any>(null);
  const [motivo, setMotivo] = useState({ codigoMotivo: '9', motivo: '' });
  const [ocupado, setOcupado] = useState<string | null>(null);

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
      setOk(n?.status === 'ERRO' ? '' : msg);
      if (n?.status === 'ERRO') setErro(`O governo recusou: ${n.erro}`);
      carregar();
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(null);
    }
  }

  async function baixarXml(n: any) {
    const s = lerSessao();
    const r = await fetch(`/api/nfse/notas/${n.id}/xml`, { headers: s ? { Authorization: `Bearer ${s.token}` } : {} });
    if (!r.ok) return setErro('Esta nota ainda não tem o XML do governo.');
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `NFSe-${n.numero ?? n.numeroDps}-${n.chaveAcesso ?? ''}.xml`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function cancelar(e: FormEvent) {
    e.preventDefault();
    const n = cancelando;
    setCancelando(null);
    await acao(n.id, () => api(`/nfse/notas/${n.id}/cancelar`, { metodo: 'POST', corpo: motivo }), `Nota ${n.numero ?? ''} cancelada.`);
  }

  return (
    <>
      <div className="mb-4 grid gap-2 md:grid-cols-4">
        <input
          placeholder="Buscar por cliente, descrição ou número"
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setPagina(1);
          }}
          className="rounded-md border border-slate-300 px-3 py-2 text-sm md:col-span-3"
        />
        <Selecao rotulo="" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Todas</option>
          <option value="EMITIDA">Autorizadas</option>
          <option value="PENDENTE">Aguardando o governo</option>
          <option value="ERRO">Recusadas</option>
          <option value="CANCELADA">Canceladas</option>
        </Selecao>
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
              <tr key={n.id} className="border-t align-top">
                <td className="p-3">
                  <div className="font-medium">{n.numero ?? `DPS ${n.numeroDps}`}</div>
                  <div className="text-xs text-slate-500">{dataHora(n.emitidaEm ?? n.criadoEm)}</div>
                  {n.ambiente !== 'producao' && <div className="text-xs text-amber-700">teste, sem valor fiscal</div>}
                </td>
                <td className="p-3">{n.cliente.nome}</td>
                <td className="p-3">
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
                    {podeEmitir && n.status === 'ERRO' && n.lancamentoId && (
                      <button
                        className="inline-flex items-center gap-1 text-marca underline disabled:opacity-50"
                        disabled={ocupado === n.id}
                        onClick={() => acao(n.id, () => api(`/nfse/lancamentos/${n.lancamentoId}`, { metodo: 'POST' }), 'Nota emitida.')}
                      >
                        <RefreshCw className="h-4 w-4" /> Emitir de novo
                      </button>
                    )}
                    {podeEmitir && (n.status === 'EMITIDA' || n.status === 'ERRO') && (
                      <button
                        className="text-red-700 underline"
                        onClick={() => {
                          setMotivo({ codigoMotivo: '9', motivo: '' });
                          setCancelando(n);
                        }}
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
                  Nenhuma nota ainda. Elas aparecem aqui quando o boleto de um contrato é emitido com a NFS-e ligada, ou quando você emite pela tela Contas a receber.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Paginacao pagina={pagina} total={res.total} porPagina={res.porPagina} ir={setPagina} />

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
        emitirComBoleto: r.emitirComBoleto ?? false,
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
  const simples = f.opcaoSimples !== '1';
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
        <Campo rotulo="Inscrição municipal" maxLength={15} value={f.inscricaoMunicipal} onChange={(e) => setF({ ...f, inscricaoMunicipal: e.target.value })} />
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
        {simples && (
          <Campo
            rotulo="Tributos aproximados % (Simples)"
            inputMode="decimal"
            placeholder="Ex.: 6"
            value={f.percentualTributosSimples}
            onChange={(e) => setF({ ...f, percentualTributosSimples: e.target.value })}
          />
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
        <div className="flex items-end md:col-span-2">
          <Caixa rotulo="Emitir a NFS-e junto com o boleto dos contratos" marcado={f.emitirComBoleto} onChange={(v) => setF({ ...f, emitirComBoleto: v })} />
        </div>
        <p className="text-xs text-slate-500 md:col-span-4">
          Com a caixa marcada, todo dia, quando o ERP emite o boleto de uma mensalidade, emite também a NFS-e e manda o número dela no mesmo e-mail. Cada contrato pode desligar a nota no
          cadastro dele.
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
  const [os, setOs] = useState<{ id: string; numero?: number } | null>(null);
  const [chave, setChave] = useState(0);

  useEffect(() => {
    setPerfil(lerSessao()?.usuario.perfil ?? '');
    const q = new URLSearchParams(window.location.search);
    if (q.get('aba') === 'config') setAba('config');
    const idOs = q.get('os');
    if (idOs)
      api(`/ordens-servico/${idOs}`)
        .then((o) => setOs({ id: idOs, numero: o.numero }))
        .catch(() => undefined);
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
      {os && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          A emissão de NFS-e direto pela{' '}
          <Link href={`/os/${os.id}`} className="font-medium underline">
            OS {os.numero}
          </Link>{' '}
          vem na próxima etapa. Por enquanto, fature a OS e emita a nota pela conta a receber dela.
        </div>
      )}
      <div className="mb-4 flex gap-2 border-b border-slate-200">
        {aba_('notas', 'Notas emitidas', FileText)}
        {aba_('config', 'Configuração', Settings)}
      </div>
      {aba === 'notas' ? <Notas key={chave} podeEmitir={perfil === 'ADMIN' || perfil === 'FINANCEIRO'} /> : <Configuracao admin={perfil === 'ADMIN'} mudou={() => setChave((k) => k + 1)} />}
    </>
  );
}
