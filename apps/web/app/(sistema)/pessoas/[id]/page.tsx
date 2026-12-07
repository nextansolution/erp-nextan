'use client';

import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { FormEvent, Suspense, useEffect, useState } from 'react';
import { Conversa } from '@/components/Conversa';
import { HistoricoPessoa } from '@/components/HistoricoPessoa';
import { Aviso, Botao, Cabecalho, Caixa, Campo, Selecao } from '@/components/ui';
import { api, formatarDocumento, formatarMoeda, somenteDigitos } from '@/lib/api';

const VAZIO = {
  tipoPessoa: 'PJ' as 'PF' | 'PJ',
  documento: '',
  nome: '',
  nomeFantasia: '',
  ehCliente: true,
  ehFornecedor: false,
  ehVendedor: false,
  ehTecnico: false,
  email: '',
  emailCobranca: '',
  telefone: '',
  whatsapp: '',
  whatsappOptin: false,
  inscricaoEstadual: '',
  inscricaoMunicipal: '',
  cep: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: '',
  uf: '',
  codigoIbge: '',
  situacao: 'ATIVO',
  contaCobrancaId: '',
  observacoes: '',
};
type Form = typeof VAZIO;

function FormPessoa() {
  const { id } = useParams<{ id: string }>();
  const novo = id === 'novo';
  const papel = useSearchParams().get('papel');
  const router = useRouter();
  const [f, setF] = useState<Form>({
    ...VAZIO,
    ehCliente: !papel || papel === 'cliente',
    ehFornecedor: papel === 'fornecedor',
    ehVendedor: papel === 'vendedor',
    ehTecnico: papel === 'tecnico',
  });
  const [optinEm, setOptinEm] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [buscando, setBuscando] = useState(false);
  const [contas, setContas] = useState<any[]>([]);
  const [resumo, setResumo] = useState<any>(null);

  useEffect(() => {
    api('/contas-bancarias').then((r) => setContas(r.filter((c: any) => c.ativo)));
  }, []);

  useEffect(() => {
    if (novo) return;
    api(`/pessoas/${id}`).then((p) => {
      const limpo = Object.fromEntries(Object.keys(VAZIO).map((k) => [k, p[k] ?? (VAZIO as any)[k]])) as Form;
      setF({ ...limpo, documento: formatarDocumento(p.documento), whatsappOptin: !!p.whatsappOptinEm });
      setOptinEm(p.whatsappOptinEm);
    });
  }, [id, novo]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const txt = (k: keyof Form) => ({
    value: f[k] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value as any),
    erro: campos[k],
  });

  async function buscarCnpj() {
    setErro('');
    setBuscando(true);
    try {
      const d = await api(`/consultas/cnpj/${somenteDigitos(f.documento)}`);
      setF((x) => ({
        ...x,
        ...Object.fromEntries(Object.entries(d).filter(([k, v]) => v && k in VAZIO)),
        documento: formatarDocumento(d.documento),
      }));
      if (d.situacaoReceita && String(d.situacaoReceita).toUpperCase() !== 'ATIVA') setErro(`Atenção: situação na Receita = ${d.situacaoReceita}`);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setBuscando(false);
    }
  }

  async function buscarCep() {
    const cep = somenteDigitos(f.cep);
    if (cep.length !== 8) return;
    try {
      const d = await api(`/consultas/cep/${cep}`);
      setF((x) => ({ ...x, logradouro: d.logradouro || x.logradouro, bairro: d.bairro || x.bairro, cidade: d.cidade, uf: d.uf }));
    } catch {
      /* CEP não encontrado: segue manual */
    }
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setOk('');
    setCampos({});
    const corpo: any = { ...f, contaCobrancaId: f.contaCobrancaId || null, uf: f.uf || null, email: f.email || null, emailCobranca: f.emailCobranca || null };
    try {
      const p = await api(novo ? '/pessoas' : `/pessoas/${id}`, { metodo: novo ? 'POST' : 'PATCH', corpo });
      // Volta para a lista, com o cadastro salvo em destaque no topo.
      // Fica na aba de onde veio, se o cadastro ainda tiver aquele papel.
      const marcado: Record<string, boolean> = { cliente: p.ehCliente, fornecedor: p.ehFornecedor, vendedor: p.ehVendedor, tecnico: p.ehTecnico };
      const lista = papel && marcado[papel] ? papel : (Object.keys(marcado).find((k) => marcado[k]) ?? 'cliente');
      router.push(`/pessoas?papel=${lista}&destaque=${p.id}`);
    } catch (e: any) {
      setErro(e.message);
      setCampos(e.campos ?? {});
      // O aviso de erro fica no topo: sobe a tela para ele aparecer (quem salvou pelo rodapé).
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function inativar() {
    if (!confirm('Inativar este cadastro? O histórico é mantido.')) return;
    await api(`/pessoas/${id}`, { metodo: 'DELETE' });
    router.push('/pessoas');
  }

  return (
    // Computador: histórico do cliente numa coluna à direita. Celular: depois do formulário, com um atalho no topo.
    <div className={novo ? 'space-y-6' : 'grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]'}>
    {!novo && (
      <aside id="historico" className="order-last scroll-mt-20">
        <div className="space-y-4 xl:sticky xl:top-4">
          <h2 className="text-lg font-semibold xl:hidden">Histórico</h2>
          <HistoricoPessoa id={id} aoCarregar={setResumo} />
        </div>
      </aside>
    )}
    <div className="min-w-0 space-y-6">
    <form onSubmit={salvar} className="space-y-6">
      <Cabecalho titulo={novo ? 'Novo cadastro' : f.nomeFantasia || f.nome}>
        {!novo && f.situacao !== 'INATIVO' && (
          <Botao type="button" variante="perigo" onClick={inativar}>
            Inativar
          </Botao>
        )}
        <Botao type="button" variante="secundario" onClick={() => router.back()}>
          Voltar
        </Botao>
        <Botao>Salvar</Botao>
      </Cabecalho>
      {!novo && resumo && (
        <a
          href="#historico"
          className={`flex items-center justify-between rounded-xl px-4 py-3 text-sm xl:hidden ${Number(resumo.receber.vencido) > 0 ? 'border-2 border-red-300 bg-red-50 font-semibold text-red-800' : 'border border-slate-200 bg-white text-slate-700'}`}
        >
          <span>
            {Number(resumo.receber.vencido) > 0 ? `Em atraso: ${formatarMoeda(resumo.receber.vencido)}` : 'Sem contas em atraso'}
            {resumo.contratos.some((c: any) => c.status === 'ATIVO') && ` · ${resumo.contratos.filter((c: any) => c.status === 'ATIVO').length} contrato(s) ativo(s)`}
          </span>
          <span className="shrink-0 text-marca underline">Ver histórico</span>
        </a>
      )}
      <Aviso>{erro}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-4">
        <Selecao rotulo="Tipo" value={f.tipoPessoa} onChange={(e) => set('tipoPessoa', e.target.value as 'PF' | 'PJ')}>
          <option value="PJ">Pessoa jurídica</option>
          <option value="PF">Pessoa física</option>
        </Selecao>
        <div className="flex items-end gap-2 md:col-span-2">
          <Campo className="flex-1" rotulo={f.tipoPessoa === 'PJ' ? 'CNPJ' : 'CPF (opcional; exigido só para boleto)'} required={f.tipoPessoa === 'PJ'} {...txt('documento')} />
          {f.tipoPessoa === 'PJ' && (
            <Botao type="button" variante="secundario" onClick={buscarCnpj} disabled={buscando}>
              {buscando ? 'Buscando…' : 'Buscar na Receita'}
            </Botao>
          )}
        </div>
        <Selecao rotulo="Situação" value={f.situacao} onChange={(e) => set('situacao', e.target.value)}>
          <option value="ATIVO">Ativo</option>
          <option value="INADIMPLENTE">Inadimplente</option>
          <option value="INATIVO">Inativo</option>
        </Selecao>
        <Campo className="md:col-span-2" rotulo={f.tipoPessoa === 'PJ' ? 'Razão social' : 'Nome completo'} required {...txt('nome')} />
        <Campo className="md:col-span-2" rotulo="Nome fantasia" {...txt('nomeFantasia')} />
        <div className="md:col-span-4">
          <p className="mb-2 text-sm font-medium text-slate-700">Este cadastro é</p>
          <div className="grid grid-cols-2 gap-3 sm:flex sm:gap-6">
            <Caixa rotulo="Cliente" marcado={f.ehCliente} onChange={(v) => set('ehCliente', v)} />
            <Caixa rotulo="Fornecedor" marcado={f.ehFornecedor} onChange={(v) => set('ehFornecedor', v)} />
            <Caixa rotulo="Vendedor" marcado={f.ehVendedor} onChange={(v) => set('ehVendedor', v)} />
            <Caixa rotulo="Técnico" marcado={f.ehTecnico} onChange={(v) => set('ehTecnico', v)} />
          </div>
        </div>
        {campos.ehCliente && <span className="text-xs text-red-600 md:col-span-4">{campos.ehCliente}</span>}
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-3">
        <h2 className="font-medium md:col-span-3">Contato</h2>
        <Campo rotulo="E-mail" type="email" {...txt('email')} />
        <Campo rotulo="E-mail para cobrança (boletos)" placeholder="vários? separe com ;" {...txt('emailCobranca')} />
        <Campo rotulo="Telefone" {...txt('telefone')} />
        <Campo rotulo="WhatsApp" {...txt('whatsapp')} />
        <Selecao rotulo="Banco de cobrança" value={f.contaCobrancaId} onChange={(e) => set('contaCobrancaId', e.target.value)}>
          <option value="">Padrão da empresa</option>
          {contas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </Selecao>
        <div className="md:col-span-2">
          <Caixa rotulo="Cliente autorizou receber cobranças pelo WhatsApp" marcado={f.whatsappOptin} onChange={(v) => set('whatsappOptin', v)} />
          {optinEm && <p className="mt-1 text-xs text-slate-500">Autorizado em {new Date(optinEm).toLocaleString('pt-BR')}</p>}
        </div>
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-6">
        <h2 className="font-medium md:col-span-6">Endereço</h2>
        <Campo rotulo="CEP" {...txt('cep')} onBlur={buscarCep} />
        <Campo className="md:col-span-4" rotulo="Logradouro" {...txt('logradouro')} />
        <Campo rotulo="Número" {...txt('numero')} />
        <Campo className="md:col-span-2" rotulo="Complemento" {...txt('complemento')} />
        <Campo className="md:col-span-2" rotulo="Bairro" {...txt('bairro')} />
        <Campo rotulo="Cidade" {...txt('cidade')} />
        <Campo rotulo="UF" maxLength={2} {...txt('uf')} />
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-2">
        <h2 className="font-medium md:col-span-2">Fiscal e observações</h2>
        <Campo rotulo="Inscrição estadual" {...txt('inscricaoEstadual')} />
        <Campo rotulo="Inscrição municipal" {...txt('inscricaoMunicipal')} />
        <label className="block text-sm md:col-span-2">
          <span className="mb-1 block font-medium text-slate-700">Observações</span>
          <textarea
            className="w-full rounded-md border border-slate-300 px-3 py-2"
            rows={3}
            value={f.observacoes}
            onChange={(e) => set('observacoes', e.target.value)}
          />
        </label>
      </section>

      {/* Botões também no fim do cadastro: fixos no rodapé enquanto rola a tela. */}
      <div className="sticky bottom-0 z-10 -mx-4 flex justify-end gap-2 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:mx-0 md:rounded-xl md:border md:px-6 md:shadow-sm">
        <Botao type="button" variante="secundario" onClick={() => router.back()} className="flex-1 py-3 md:flex-none md:py-2">
          Voltar
        </Botao>
        <Botao className="flex-1 py-3 md:flex-none md:py-2">Salvar</Botao>
      </div>
    </form>
    {!novo && <Conversa pessoaId={id} />}
    </div>
    </div>
  );
}

export default function Pagina() {
  return (
    <Suspense>
      <FormPessoa />
    </Suspense>
  );
}
