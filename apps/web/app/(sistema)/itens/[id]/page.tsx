'use client';

import { ChevronDown, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { BarraSalvar } from '@/components/BarraSalvar';
import { urlSalvo } from '@/lib/destaque';
import { CampoNcm } from '@/components/CampoNcm';
import { Aviso, Botao, Cabecalho, Caixa, Campo, Selecao, Selo } from '@/components/ui';
import { api } from '@/lib/api';
import { formatarNcm, PerfilFiscal, resumoPerfil, Tabelas, tabelasFiscais } from '@/lib/fiscal';

const VAZIO = {
  codigo: '',
  descricao: '',
  tipo: 'PRODUTO',
  unidade: 'UN',
  preco: '0,00',
  gtin: '',
  ncm: '',
  cest: '',
  codigoServico: '',
  nbs: '',
  perfilFiscalId: '',
  observacoes: '',
  ativo: true,
};
const UNIDADES = [
  ['UN', 'Unidade'],
  ['PC', 'Peça'],
  ['CX', 'Caixa'],
  ['KIT', 'Kit'],
  ['KG', 'Quilo'],
  ['M', 'Metro'],
  ['M2', 'Metro quadrado'],
  ['L', 'Litro'],
  ['H', 'Hora'],
  ['MES', 'Mês'],
];

type Sugestao = {
  ncm: { codigo: string; descricao: string | null; motivo: string; conferido: boolean }[];
  cest: { codigo: string; motivo: string } | null;
  cClassTrib: { codigo: string; motivo: string } | null;
  codigoServico: { codigo: string; motivo: string } | null;
  nbs: { codigo: string; motivo: string } | null;
  aviso: string;
};

export default function FormItem() {
  const { id } = useParams<{ id: string }>();
  const novo = id === 'novo';
  const router = useRouter();
  const [f, setF] = useState(VAZIO);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [perfis, setPerfis] = useState<PerfilFiscal[]>([]);
  const [regime, setRegime] = useState<string | null | undefined>(undefined);
  const [tabelas, setTabelas] = useState<Tabelas | null>(null);
  const [sugestao, setSugestao] = useState<Sugestao | null>(null);
  const [sugerindo, setSugerindo] = useState(false);
  const [maisFiscal, setMaisFiscal] = useState(false);

  useEffect(() => {
    api('/perfis-fiscais')
      .then((r) => {
        setPerfis(r.perfis.filter((p: PerfilFiscal) => p.ativo));
        setRegime(r.regime);
      })
      .catch(() => setRegime(null));
    tabelasFiscais().then(setTabelas).catch(() => {});
    if (novo) return;
    api(`/itens/${id}`).then((i) =>
      setF({
        ...VAZIO,
        ...Object.fromEntries(Object.entries(i).filter(([k, v]) => k in VAZIO && v !== null)),
        preco: Number(i.preco).toLocaleString('pt-BR', { minimumFractionDigits: 2 }),
      }),
    );
  }, [id, novo]);

  const produto = f.tipo === 'PRODUTO';
  const doTipo = perfis.filter((p) => p.tipo === f.tipo);
  const padrao = doTipo.find((p) => p.padrao) ?? doTipo[0];
  const perfil = doTipo.find((p) => p.id === f.perfilFiscalId) ?? padrao;

  const txt = (k: keyof typeof VAZIO) => ({
    value: f[k] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }),
    erro: campos[k],
  });

  async function sugerir() {
    setErro('');
    setSugerindo(true);
    try {
      setSugestao(await api('/fiscal/sugerir', { metodo: 'POST', corpo: { descricao: f.descricao, tipo: f.tipo } }));
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setSugerindo(false);
    }
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setOk('');
    setCampos({});
    const corpo = {
      ...f,
      ncm: produto ? f.ncm || null : null,
      cest: produto ? f.cest || null : null,
      gtin: produto ? f.gtin || null : null,
      codigoServico: produto ? null : f.codigoServico || null,
      nbs: produto ? null : f.nbs || null,
      perfilFiscalId: f.perfilFiscalId && doTipo.some((p) => p.id === f.perfilFiscalId) ? f.perfilFiscalId : null,
    };
    try {
      const i = await api(novo ? '/itens' : `/itens/${id}`, { metodo: novo ? 'POST' : 'PATCH', corpo });
      // Volta para a lista com o item selecionado; a lista mostra o aviso "salvo".
      router.push(urlSalvo('/itens', i.id));
    } catch (e: any) {
      setErro(e.message);
      setCampos(e.campos ?? {});
    }
  }

  const perfilComClass = (c: string) => doTipo.find((p) => p.cClassTrib === c);

  return (
    <form onSubmit={salvar} className="space-y-6">
      <Cabecalho titulo={novo ? (produto ? 'Novo produto' : 'Novo serviço') : f.descricao}>
        <Botao type="button" variante="secundario" onClick={() => router.push('/itens')}>
          Voltar
        </Botao>
      </Cabecalho>
      <Aviso>{erro}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>

      <section className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-4 md:p-6">
        <div className="flex gap-2 md:col-span-4" role="radiogroup" aria-label="Tipo">
          {[
            ['PRODUTO', 'Produto'],
            ['SERVICO', 'Serviço'],
          ].map(([v, r]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={f.tipo === v}
              onClick={() => setF({ ...f, tipo: v, perfilFiscalId: '' })}
              className={`flex-1 rounded-lg border px-4 py-2 text-sm font-medium md:flex-none ${f.tipo === v ? 'border-marca bg-marca-clara text-marca' : 'border-slate-300 bg-white text-slate-600'}`}
            >
              {r}
            </button>
          ))}
        </div>
        <Campo className="md:col-span-3" rotulo="Descrição" required placeholder={produto ? 'Ex.: Notebook Dell Inspiron 15' : 'Ex.: Formatação com backup'} {...txt('descricao')} />
        <Campo rotulo="Código" required placeholder="Ex.: NB-001" {...txt('codigo')} />
        <Campo rotulo="Preço (R$)" required inputMode="decimal" {...txt('preco')} />
        <Selecao rotulo="Unidade" value={f.unidade} onChange={(e) => setF({ ...f, unidade: e.target.value })}>
          {UNIDADES.some(([u]) => u === f.unidade) ? null : <option value={f.unidade}>{f.unidade}</option>}
          {UNIDADES.map(([u, r]) => (
            <option key={u} value={u}>
              {u} · {r}
            </option>
          ))}
        </Selecao>
        {produto && <Campo rotulo="Código de barras (GTIN/EAN)" inputMode="numeric" placeholder="Se tiver, na embalagem" {...txt('gtin')} />}
        <div className="flex items-end">
          <Caixa rotulo="Ativo" marcado={f.ativo} onChange={(v) => setF({ ...f, ativo: v })} />
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-4">
          <div>
            <h2 className="font-medium">Parte fiscal (para a nota)</h2>
            <p className="text-xs text-slate-500">
              {produto ? 'Escolha o NCM e confira o perfil fiscal. O resto vem do perfil.' : 'Informe o código do serviço e confira o perfil fiscal.'}
            </p>
          </div>
          <Botao type="button" variante="secundario" disabled={sugerindo || f.descricao.trim().length < 3} onClick={sugerir} className="inline-flex items-center gap-2">
            <Sparkles className="h-4 w-4" aria-hidden /> {sugerindo ? 'Pensando…' : 'Sugerir com IA'}
          </Botao>
        </div>

        {regime === null && (
          <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 md:col-span-4">
            Falta dizer o regime tributário da empresa. Escolha em{' '}
            <Link href="/empresa" className="underline">
              Dados da empresa
            </Link>{' '}
            e a parte fiscal passa a se preencher sozinha.
          </div>
        )}

        {sugestao && (
          <div className="space-y-2 rounded-lg border border-marca/30 bg-marca-clara p-3 text-sm md:col-span-4">
            <div className="flex items-center gap-2 font-medium text-marca">
              <Sparkles className="h-4 w-4" aria-hidden /> Sugestão da IA
            </div>
            {sugestao.ncm.map((n) => (
              <div key={n.codigo} className="flex flex-wrap items-center gap-2">
                <span>
                  NCM <b>{formatarNcm(n.codigo)}</b> {n.descricao && <span className="text-slate-600">{n.descricao}</span>}
                  <span className="block text-xs text-slate-500">{n.motivo}</span>
                </span>
                <button type="button" className="ml-auto text-marca underline" onClick={() => setF({ ...f, ncm: n.codigo })}>
                  Usar
                </button>
              </div>
            ))}
            {produto && !sugestao.ncm.length && <p className="text-slate-600">A IA não encontrou um NCM seguro. Use a busca abaixo.</p>}
            {sugestao.cest && (
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  CEST <b>{sugestao.cest.codigo}</b> <span className="block text-xs text-slate-500">{sugestao.cest.motivo}</span>
                </span>
                <button type="button" className="ml-auto text-marca underline" onClick={() => setF({ ...f, cest: sugestao.cest!.codigo })}>
                  Usar
                </button>
              </div>
            )}
            {sugestao.codigoServico && (
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  Código de serviço <b>{sugestao.codigoServico.codigo}</b> <span className="block text-xs text-slate-500">{sugestao.codigoServico.motivo}</span>
                </span>
                <button type="button" className="ml-auto text-marca underline" onClick={() => setF({ ...f, codigoServico: sugestao.codigoServico!.codigo })}>
                  Usar
                </button>
              </div>
            )}
            {sugestao.nbs && (
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  NBS <b>{sugestao.nbs.codigo}</b> <span className="block text-xs text-slate-500">{sugestao.nbs.motivo}</span>
                </span>
                <button type="button" className="ml-auto text-marca underline" onClick={() => setF({ ...f, nbs: sugestao.nbs!.codigo })}>
                  Usar
                </button>
              </div>
            )}
            {sugestao.cClassTrib && (
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  Reforma (IBS/CBS): classificação <b>{sugestao.cClassTrib.codigo}</b>
                  <span className="block text-xs text-slate-500">{sugestao.cClassTrib.motivo}</span>
                </span>
                {perfil?.cClassTrib === sugestao.cClassTrib.codigo ? (
                  <span className="ml-auto text-xs text-green-700">o perfil escolhido já usa esta</span>
                ) : perfilComClass(sugestao.cClassTrib.codigo) ? (
                  <button type="button" className="ml-auto text-marca underline" onClick={() => setF({ ...f, perfilFiscalId: perfilComClass(sugestao.cClassTrib!.codigo)!.id })}>
                    Usar o perfil {perfilComClass(sugestao.cClassTrib.codigo)!.nome}
                  </button>
                ) : (
                  <Link href="/perfis-fiscais" className="ml-auto text-xs text-marca underline">
                    Nenhum perfil usa esta: criar em Perfis fiscais
                  </Link>
                )}
              </div>
            )}
            <p className="text-xs text-slate-600">{sugestao.aviso}</p>
          </div>
        )}

        {produto ? (
          <>
            <div className="md:col-span-3">
              <CampoNcm valor={f.ncm} aoMudar={(ncm) => setF((x) => ({ ...x, ncm }))} erro={campos.ncm} />
            </div>
            <div>
              <Campo rotulo="CEST" inputMode="numeric" placeholder="Só se tiver substituição tributária" {...txt('cest')} />
            </div>
          </>
        ) : (
          <>
            <Campo className="md:col-span-2" rotulo="Código do serviço (LC 116)" placeholder="Ex.: 14.01" {...txt('codigoServico')} />
            <Campo className="md:col-span-2" rotulo="NBS" inputMode="numeric" placeholder="9 dígitos (NFS-e nacional)" {...txt('nbs')} />
          </>
        )}

        <div className="md:col-span-4">
          <Selecao rotulo="Perfil fiscal" value={perfil?.id ?? ''} onChange={(e) => setF({ ...f, perfilFiscalId: e.target.value })} disabled={!doTipo.length}>
            {!doTipo.length && <option value="">Nenhum perfil ainda</option>}
            {doTipo.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
                {p.padrao ? ' (padrão)' : ''}
              </option>
            ))}
          </Selecao>
          {perfil && (
            <div className="mt-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <button type="button" className="flex w-full items-center gap-2 text-left" onClick={() => setMaisFiscal(!maisFiscal)} aria-expanded={maisFiscal}>
                <span className="flex-1">{resumoPerfil(perfil, tabelas, regime)}</span>
                {!perfil.conferido && <Selo texto="a conferir com o contador" />}
                <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${maisFiscal ? 'rotate-180' : ''}`} aria-hidden />
              </button>
              {maisFiscal && (
                <p className="mt-2">
                  ICMS, PIS/COFINS, IPI e a classificação do IBS/CBS (reforma tributária) vêm do perfil e valem para todos os itens que usam esse perfil. Para mudar,{' '}
                  <Link href="/perfis-fiscais" className="text-marca underline">
                    abra Perfis fiscais
                  </Link>
                  .
                </p>
              )}
            </div>
          )}
        </div>
      </section>

      <BarraSalvar>
        <Botao type="button" variante="secundario" onClick={() => router.push('/itens')}>
          Voltar
        </Botao>
        <Botao>Salvar</Botao>
      </BarraSalvar>
    </form>
  );
}
