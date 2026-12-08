'use client';

import { FormEvent, useEffect, useState } from 'react';
import { BarraSalvar } from '@/components/BarraSalvar';
import { Aviso, Botao, Cabecalho, Caixa, Campo, Selecao, Selo } from '@/components/ui';
import { api, ErroApi, lerSessao } from '@/lib/api';
import { ehSimples, Opcao, PerfilFiscal, REGIMES, resumoPerfil, Tabelas, tabelasFiscais } from '@/lib/fiscal';

const NOVO: Partial<PerfilFiscal> = { nome: '', tipo: 'PRODUTO', padrao: false, origem: '0', cClassTrib: '000001', conferido: false, ativo: true };
const pct = (v?: string | null) => (v == null ? '' : String(Number(v)).replace('.', ','));

function Lista({ rotulo, valor, opcoes, aoMudar, vazio = 'Não se aplica' }: { rotulo: string; valor?: string | null; opcoes: Opcao[]; aoMudar: (v: string) => void; vazio?: string }) {
  return (
    <Selecao rotulo={rotulo} value={valor ?? ''} onChange={(e) => aoMudar(e.target.value)}>
      <option value="">{vazio}</option>
      {opcoes.map((o) => (
        <option key={o.codigo} value={o.codigo}>
          {o.codigo} · {o.descricao}
        </option>
      ))}
    </Selecao>
  );
}

/** Formulário do perfil: os impostos agrupados, com listas no lugar de códigos soltos. */
function Editor({ inicial, tabelas, regime, fechar, salvo }: { inicial: Partial<PerfilFiscal>; tabelas: Tabelas; regime: string | null; fechar: () => void; salvo: () => void }) {
  const [f, setF] = useState<any>({
    ...inicial,
    icmsAliquota: pct(inicial.icmsAliquota),
    pisAliquota: pct(inicial.pisAliquota),
    cofinsAliquota: pct(inicial.cofinsAliquota),
    ipiAliquota: pct(inicial.ipiAliquota),
    issAliquota: pct(inicial.issAliquota),
  });
  const [erro, setErro] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  const produto = f.tipo === 'PRODUTO';
  const simples = ehSimples(regime);
  const comum = tabelas.cClassTribComuns.find((c) => c.codigo === f.cClassTrib);
  const cst = /^\d{6}$/.test(f.cClassTrib ?? '') ? f.cClassTrib.slice(0, 3) : '';

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setCampos({});
    setOcupado(true);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id, ibsCbsCst, criadoEm, atualizadoEm, empresaId, ...corpo } = f;
    for (const k of ['cfopEstadual', 'cfopInterestadual', 'icmsCst', 'pisCst', 'cofinsCst', 'ipiCst', 'ipiEnquadramento', 'cClassTrib', 'observacoes']) corpo[k] = corpo[k] || null;
    for (const k of ['icmsAliquota', 'pisAliquota', 'cofinsAliquota', 'ipiAliquota', 'issAliquota']) corpo[k] = corpo[k] === '' || corpo[k] == null ? null : corpo[k];
    if (!produto) Object.assign(corpo, { cfopEstadual: null, cfopInterestadual: null, icmsCst: null, icmsAliquota: null, ipiCst: null, ipiAliquota: null, ipiEnquadramento: null });
    else corpo.issAliquota = null;
    try {
      await api(id ? `/perfis-fiscais/${id}` : '/perfis-fiscais', { metodo: id ? 'PATCH' : 'POST', corpo });
      salvo();
    } catch (e: any) {
      if (e instanceof ErroApi) setCampos(e.campos);
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  const secao = 'grid grid-cols-1 gap-3 md:col-span-4 md:grid-cols-4';
  return (
    <form onSubmit={salvar} className="mt-3 grid grid-cols-1 gap-4 rounded-lg bg-slate-50 p-3 md:grid-cols-4">
      {erro && (
        <div className="md:col-span-4">
          <Aviso>{erro}</Aviso>
        </div>
      )}
      <div className={secao}>
        <Campo className="md:col-span-2" rotulo="Nome do perfil" required placeholder="Ex.: Revenda de mercadoria" value={f.nome} onChange={(e) => set('nome', e.target.value)} erro={campos.nome} />
        <Selecao rotulo="Para" value={f.tipo} onChange={(e) => set('tipo', e.target.value)} disabled={!!f.id}>
          <option value="PRODUTO">Produtos</option>
          <option value="SERVICO">Serviços</option>
        </Selecao>
        <div className="flex flex-col justify-end">
          <Caixa rotulo="Perfil padrão" marcado={!!f.padrao} onChange={(v) => set('padrao', v)} />
        </div>
      </div>

      {produto && (
        <div className={secao}>
          <h3 className="font-medium md:col-span-4">ICMS</h3>
          <Lista rotulo="Origem da mercadoria" valor={f.origem === '0' ? '' : f.origem} opcoes={tabelas.origens.filter((o) => o.codigo !== '0')} aoMudar={(v) => set('origem', v || '0')} vazio="0 · Nacional" />
          <Lista rotulo={simples ? 'CSOSN' : 'CST do ICMS'} valor={f.icmsCst} opcoes={simples ? tabelas.csosn : tabelas.cstIcms} aoMudar={(v) => set('icmsCst', v)} vazio="Escolha…" />
          <Campo rotulo="CFOP dentro do estado" inputMode="numeric" maxLength={4} placeholder="Ex.: 5102" value={f.cfopEstadual ?? ''} onChange={(e) => set('cfopEstadual', e.target.value)} erro={campos.cfopEstadual} />
          <Campo rotulo="CFOP para outro estado" inputMode="numeric" maxLength={4} placeholder="Ex.: 6102" value={f.cfopInterestadual ?? ''} onChange={(e) => set('cfopInterestadual', e.target.value)} erro={campos.cfopInterestadual} />
          {!simples && <Campo rotulo="Alíquota do ICMS (%)" inputMode="decimal" placeholder="Conforme o estado" value={f.icmsAliquota} onChange={(e) => set('icmsAliquota', e.target.value)} erro={campos.icmsAliquota} />}
        </div>
      )}

      <div className={secao}>
        <h3 className="font-medium md:col-span-4">PIS e COFINS</h3>
        <Lista rotulo="CST do PIS" valor={f.pisCst} opcoes={tabelas.cstPisCofins} aoMudar={(v) => set('pisCst', v)} />
        <Campo rotulo="Alíquota do PIS (%)" inputMode="decimal" value={f.pisAliquota} onChange={(e) => set('pisAliquota', e.target.value)} erro={campos.pisAliquota} />
        <Lista rotulo="CST da COFINS" valor={f.cofinsCst} opcoes={tabelas.cstPisCofins} aoMudar={(v) => set('cofinsCst', v)} />
        <Campo rotulo="Alíquota da COFINS (%)" inputMode="decimal" value={f.cofinsAliquota} onChange={(e) => set('cofinsAliquota', e.target.value)} erro={campos.cofinsAliquota} />
      </div>

      {produto ? (
        <div className={secao}>
          <h3 className="font-medium md:col-span-4">
            IPI <span className="text-xs font-normal text-slate-500">(só para quem fabrica ou importa; quem só revende deixa em branco)</span>
          </h3>
          <Lista rotulo="CST do IPI" valor={f.ipiCst} opcoes={tabelas.cstIpi} aoMudar={(v) => set('ipiCst', v)} />
          <Campo rotulo="Alíquota do IPI (%)" inputMode="decimal" value={f.ipiAliquota} onChange={(e) => set('ipiAliquota', e.target.value)} erro={campos.ipiAliquota} />
          <Campo rotulo="Enquadramento" inputMode="numeric" maxLength={3} placeholder="999" value={f.ipiEnquadramento ?? ''} onChange={(e) => set('ipiEnquadramento', e.target.value)} erro={campos.ipiEnquadramento} />
        </div>
      ) : (
        <div className={secao}>
          <h3 className="font-medium md:col-span-4">ISS</h3>
          <Campo rotulo="Alíquota do ISS (%)" inputMode="decimal" placeholder="De 2% a 5%, conforme a cidade" value={f.issAliquota} onChange={(e) => set('issAliquota', e.target.value)} erro={campos.issAliquota} />
        </div>
      )}

      <div className={secao}>
        <h3 className="font-medium md:col-span-4">Reforma tributária (IBS e CBS)</h3>
        <div className="md:col-span-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Classificação tributária (cClassTrib)</span>
            <input
              list="cclasstrib-comuns"
              inputMode="numeric"
              maxLength={6}
              className={`w-full rounded-lg border bg-white px-3 py-2 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 ${campos.cClassTrib ? 'border-red-400' : 'border-slate-300'}`}
              value={f.cClassTrib ?? ''}
              onChange={(e) => set('cClassTrib', e.target.value.replace(/\D/g, ''))}
            />
            <datalist id="cclasstrib-comuns">
              {tabelas.cClassTribComuns.map((c) => (
                <option key={c.codigo} value={c.codigo}>
                  {c.descricao}
                </option>
              ))}
            </datalist>
          </label>
          <span className={`mt-1 block text-xs ${campos.cClassTrib ? 'text-red-600' : 'text-slate-500'}`}>
            {campos.cClassTrib ?? (cst ? `CST ${cst}${tabelas.cstIbsCbs[cst] ? ` · ${tabelas.cstIbsCbs[cst]}` : ''}${comum ? ` · ${comum.descricao}` : ''}` : 'A mais comum é 000001 (tributação integral).')}
          </span>
        </div>
        <p className="text-xs text-slate-500 md:col-span-2 md:self-center">
          {simples
            ? 'No Simples Nacional o IBS e a CBS passam a entrar na nota em 2027. Deixe a classificação pronta.'
            : `Em 2026 a nota leva o IBS e a CBS com as alíquotas de teste (CBS ${tabelas.aliquotasTeste2026.cbs.replace('.', ',')}% e IBS ${tabelas.aliquotasTeste2026.ibsEstadual.replace('.', ',')}%), calculadas na emissão.`}
        </p>
      </div>

      <div className="md:col-span-4">
        <Caixa rotulo="Conferido pelo contador" marcado={!!f.conferido} onChange={(v) => set('conferido', v)} />
      </div>

      <div className="md:col-span-4">
        <BarraSalvar embutida>
          <Botao type="button" variante="secundario" onClick={fechar}>
            Voltar
          </Botao>
          <Botao disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</Botao>
        </BarraSalvar>
      </div>
    </form>
  );
}

export default function PerfisFiscais() {
  const perfilUsuario = lerSessao()?.usuario.perfil;
  const pode = perfilUsuario === 'ADMIN' || perfilUsuario === 'FINANCEIRO';
  const [dados, setDados] = useState<{ regime: string | null; perfis: PerfilFiscal[] } | null>(null);
  const [tabelas, setTabelas] = useState<Tabelas | null>(null);
  const [editando, setEditando] = useState<Partial<PerfilFiscal> | null>(null);
  const [regimeNovo, setRegimeNovo] = useState('');
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const carregar = () => api('/perfis-fiscais').then(setDados);
  useEffect(() => {
    carregar();
    tabelasFiscais().then(setTabelas);
  }, []);

  async function salvarRegime() {
    setErro('');
    try {
      await api('/empresa', { metodo: 'PATCH', corpo: { regimeTributario: regimeNovo } });
      await carregar();
      setOk('Perfis criados. Confira com o seu contador e marque "Conferido pelo contador".');
    } catch (e: any) {
      setErro(e.message);
    }
  }

  if (!dados || !tabelas) return <p className="text-sm text-slate-500">Carregando…</p>;
  const grupos: [string, PerfilFiscal[]][] = [
    ['Produtos', dados.perfis.filter((p) => p.tipo === 'PRODUTO')],
    ['Serviços', dados.perfis.filter((p) => p.tipo === 'SERVICO')],
  ];
  return (
    <>
      <Cabecalho titulo="Perfis fiscais">
        {pode && dados.regime && (
          <Botao type="button" onClick={() => setEditando({ ...NOVO })}>
            Novo perfil
          </Botao>
        )}
      </Cabecalho>
      <p className="mb-4 text-sm text-slate-600">
        O perfil fiscal junta os impostos que se repetem (ICMS, PIS/COFINS, IPI, ISS e o IBS/CBS da reforma). Cada produto ou serviço só aponta para um perfil, e o perfil padrão já entra
        sozinho nos cadastros novos. Os perfis sugeridos pelo ERP ficam &quot;a conferir&quot; até o seu contador revisar.
      </p>
      <div className="space-y-3">
        <Aviso>{erro}</Aviso>
        <Aviso tipo="ok">{ok}</Aviso>
      </div>

      {!dados.regime && (
        <section className="my-4 grid grid-cols-1 gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 md:grid-cols-3">
          <div className="text-sm md:col-span-3">
            <b>Qual é o regime tributário da empresa?</b> Com ele o ERP cria os perfis mais comuns já preenchidos.
          </div>
          <Selecao rotulo="Regime tributário" value={regimeNovo} onChange={(e) => setRegimeNovo(e.target.value)}>
            <option value="">Escolha…</option>
            {REGIMES.map((r) => (
              <option key={r.codigo} value={r.codigo}>
                {r.descricao}
              </option>
            ))}
          </Selecao>
          <div className="flex items-end">
            <Botao type="button" disabled={!regimeNovo || perfilUsuario !== 'ADMIN'} onClick={salvarRegime}>
              Criar perfis
            </Botao>
          </div>
          {perfilUsuario !== 'ADMIN' && <p className="text-xs text-amber-900 md:col-span-3">Só o administrador escolhe o regime.</p>}
        </section>
      )}

      {editando && !editando.id && (
        <div className="my-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="font-medium">Novo perfil</h2>
          <Editor
            inicial={editando}
            tabelas={tabelas}
            regime={dados.regime}
            fechar={() => setEditando(null)}
            salvo={() => {
              setEditando(null);
              setOk('Perfil criado.');
              carregar();
            }}
          />
        </div>
      )}

      {grupos.map(([titulo, lista]) =>
        lista.length ? (
          <section key={titulo} className="my-4 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{titulo}</h2>
            {lista.map((p) => (
              <div key={p.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-medium">
                    {p.nome} {p.padrao && <Selo texto="Padrão" cor="azul" />} {p.conferido ? <Selo texto="Conferido" cor="verde" /> : <Selo texto="A conferir com o contador" />}{' '}
                    {!p.ativo && <Selo texto="Inativo" />}
                  </div>
                  {pode && editando?.id !== p.id && (
                    <div className="flex gap-3 text-sm">
                      <button className="text-marca underline" onClick={() => setEditando(p)}>
                        Editar
                      </button>
                      <button
                        className="text-marca underline"
                        onClick={async () => {
                          await api(`/perfis-fiscais/${p.id}`, { metodo: 'PATCH', corpo: { ativo: !p.ativo } }).catch((e) => setErro(e.message));
                          carregar();
                        }}
                      >
                        {p.ativo ? 'Desativar' : 'Reativar'}
                      </button>
                    </div>
                  )}
                </div>
                <div className="mt-1 text-xs text-slate-500">{resumoPerfil(p, tabelas, dados.regime)}</div>
                {editando?.id === p.id && (
                  <Editor
                    inicial={p}
                    tabelas={tabelas}
                    regime={dados.regime}
                    fechar={() => setEditando(null)}
                    salvo={() => {
                      setEditando(null);
                      setOk('Perfil salvo.');
                      carregar();
                    }}
                  />
                )}
              </div>
            ))}
          </section>
        ) : null,
      )}
    </>
  );
}
