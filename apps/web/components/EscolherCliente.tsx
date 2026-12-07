'use client';

import { Plus, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Aviso, Botao, Campo, Selecao } from '@/components/ui';
import { api, ErroApi, formatarDocumento, somenteDigitos } from '@/lib/api';

type Pessoa = { id: string; nome: string; nomeFantasia?: string | null; documento: string; cidade?: string | null; uf?: string | null; vencido?: string };

const nomeDe = (p: Pessoa) => p.nomeFantasia || p.nome;

/**
 * Escolhe o cliente digitando nome, CPF/CNPJ ou e-mail (a lista cresce, um select não serve),
 * e permite cadastrar um cliente novo ali mesmo, com busca na Receita.
 */
export function EscolherCliente({
  valor,
  aoEscolher,
  rotulo = 'Cliente',
  className = '',
}: {
  valor: string;
  aoEscolher: (p: Pessoa | null) => void;
  rotulo?: string;
  className?: string;
}) {
  const [escolhido, setEscolhido] = useState<Pessoa | null>(null);
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState(false);
  const [resultados, setResultados] = useState<Pessoa[]>([]);
  const [novo, setNovo] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);

  // Mantém o nome na tela quando o valor vem de fora (ex.: link com ?clienteId=).
  useEffect(() => {
    if (!valor) return setEscolhido(null);
    if (escolhido?.id !== valor) api(`/pessoas/${valor}`).then(setEscolhido).catch(() => setEscolhido(null));
  }, [valor]);

  useEffect(() => {
    if (!aberto) return;
    const t = setTimeout(() => {
      // Inadimplentes também podem abrir OS/pedido; só os inativos ficam de fora.
      const q = new URLSearchParams({ papel: 'cliente', porPagina: '8' });
      if (busca.trim()) q.set('busca', busca.trim());
      api(`/pessoas?${q}`).then((r) => setResultados(r.dados.filter((p: any) => p.situacao !== 'INATIVO')));
    }, 250);
    return () => clearTimeout(t);
  }, [busca, aberto]);

  useEffect(() => {
    const fora = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);

  function escolher(p: Pessoa | null) {
    setEscolhido(p);
    setAberto(false);
    setBusca('');
    aoEscolher(p);
  }

  return (
    <div className={`text-sm ${className}`} ref={caixa}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-medium text-slate-700">{rotulo}</span>
        <button type="button" onClick={() => setNovo(true)} className="inline-flex items-center gap-1 text-sm font-medium text-marca hover:underline">
          <Plus className="h-4 w-4" aria-hidden /> Novo cliente
        </button>
      </div>
      {escolhido ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-marca/40 bg-marca-clara/40 px-3 py-2">
          <div className="min-w-0">
            <div className="truncate font-medium text-slate-900">{nomeDe(escolhido)}</div>
            <div className="truncate text-xs text-slate-500">
              {formatarDocumento(escolhido.documento)}
              {escolhido.cidade && ` · ${escolhido.cidade}/${escolhido.uf}`}
            </div>
          </div>
          <button type="button" onClick={() => escolher(null)} className="shrink-0 rounded p-1 text-slate-500 hover:bg-white" aria-label="Trocar cliente">
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setAberto(true);
            }}
            onFocus={() => setAberto(true)}
            placeholder="Digite nome, CPF/CNPJ ou e-mail"
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-base outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 md:text-sm"
          />
          {aberto && (
            <ul className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
              {resultados.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => escolher(p)} className="block w-full px-3 py-2.5 text-left hover:bg-marca-clara">
                    <div className="font-medium text-slate-900">{nomeDe(p)}</div>
                    <div className="text-xs text-slate-500">
                      {formatarDocumento(p.documento)}
                      {p.cidade && ` · ${p.cidade}/${p.uf}`}
                      {Number(p.vencido) > 0 && <span className="ml-1 font-semibold text-red-700">· em atraso</span>}
                    </div>
                  </button>
                </li>
              ))}
              {!resultados.length && <li className="px-3 py-2 text-slate-500">Nenhum cliente encontrado.</li>}
              <li className="border-t border-slate-100">
                <button type="button" onClick={() => setNovo(true)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left font-medium text-marca hover:bg-marca-clara">
                  <Plus className="h-4 w-4" aria-hidden /> Cadastrar novo cliente{busca.trim() && `: "${busca.trim()}"`}
                </button>
              </li>
            </ul>
          )}
        </div>
      )}
      {novo &&
        createPortal(
          <ClienteRapido
            inicial={busca}
            fechar={() => setNovo(false)}
            salvo={(p) => {
              setNovo(false);
              escolher(p);
            }}
          />,
          document.body,
        )}
    </div>
  );
}

/** Cadastro rápido de cliente: o essencial para abrir a OS/pedido. O resto se completa depois no cadastro. */
function ClienteRapido({ inicial, fechar, salvo }: { inicial: string; fechar: () => void; salvo: (p: Pessoa) => void }) {
  const soDigitos = somenteDigitos(inicial);
  const [f, setF] = useState<any>({
    tipoPessoa: soDigitos.length === 11 ? 'PF' : 'PJ',
    documento: soDigitos.length >= 11 ? formatarDocumento(soDigitos) : '',
    nome: soDigitos ? '' : inicial,
    nomeFantasia: '',
    email: '',
    whatsapp: '',
  });
  const [extra, setExtra] = useState<any>({});
  const [erro, setErro] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const set = (k: string, v: string) => setF((x: any) => ({ ...x, [k]: v }));

  async function buscarCnpj() {
    setErro('');
    setOcupado(true);
    try {
      const d = await api(`/consultas/cnpj/${somenteDigitos(f.documento)}`);
      setF((x: any) => ({ ...x, nome: d.nome ?? x.nome, nomeFantasia: d.nomeFantasia ?? x.nomeFantasia, email: d.email ?? x.email, documento: formatarDocumento(d.documento) }));
      // Endereço e telefone vindos da Receita entram no cadastro sem aparecer aqui.
      const { nome, nomeFantasia, email, documento, situacaoReceita, ...resto } = d;
      setExtra(Object.fromEntries(Object.entries(resto).filter(([, v]) => v)));
      if (situacaoReceita && String(situacaoReceita).toUpperCase() !== 'ATIVA') setErro(`Atenção: situação na Receita = ${situacaoReceita}`);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  async function salvar() {
    setErro('');
    setCampos({});
    setOcupado(true);
    try {
      const corpo = { ...extra, ...f, ehCliente: true, email: f.email || null, nomeFantasia: f.nomeFantasia || null, whatsapp: f.whatsapp || null };
      const permitidos = ['tipoPessoa', 'documento', 'nome', 'nomeFantasia', 'email', 'whatsapp', 'telefone', 'cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'codigoIbge', 'inscricaoEstadual', 'ehCliente'];
      const p = await api('/pessoas', { metodo: 'POST', corpo: Object.fromEntries(Object.entries(corpo).filter(([k]) => permitidos.includes(k))) });
      salvo(p);
    } catch (e: any) {
      if (e instanceof ErroApi) setCampos(e.campos ?? {});
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 sm:items-center sm:p-4" onClick={fechar}>
      <div
        role="dialog"
        aria-label="Novo cliente"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') fechar();
          // Enter salva o cadastro rápido, sem enviar o formulário da tela de trás.
          if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
            e.preventDefault();
            salvar();
          }
        }}
        className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-2xl sm:max-w-lg sm:rounded-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Novo cliente</h2>
          <button type="button" onClick={fechar} className="rounded p-1 text-slate-500 hover:bg-slate-100" aria-label="Fechar">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Selecao rotulo="Tipo" value={f.tipoPessoa} onChange={(e) => set('tipoPessoa', e.target.value)}>
            <option value="PJ">Pessoa jurídica</option>
            <option value="PF">Pessoa física</option>
          </Selecao>
          <div className="flex items-end gap-2">
            <Campo
              className="flex-1"
              rotulo={f.tipoPessoa === 'PJ' ? 'CNPJ' : 'CPF (opcional)'}
              inputMode="numeric"
              autoFocus
              value={f.documento}
              onChange={(e) => set('documento', e.target.value)}
              onBlur={() => set('documento', formatarDocumento(somenteDigitos(f.documento)))}
              erro={campos.documento}
            />
          </div>
          {f.tipoPessoa === 'PJ' && (
            <Botao type="button" variante="secundario" className="sm:col-span-2" disabled={ocupado || somenteDigitos(f.documento).length !== 14} onClick={buscarCnpj}>
              {ocupado ? 'Buscando…' : 'Buscar dados na Receita'}
            </Botao>
          )}
          <Campo className="sm:col-span-2" rotulo={f.tipoPessoa === 'PJ' ? 'Razão social' : 'Nome completo'} value={f.nome} onChange={(e) => set('nome', e.target.value)} erro={campos.nome} />
          {f.tipoPessoa === 'PJ' && <Campo className="sm:col-span-2" rotulo="Nome fantasia" value={f.nomeFantasia} onChange={(e) => set('nomeFantasia', e.target.value)} />}
          <Campo rotulo="E-mail" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} erro={campos.email} />
          <Campo rotulo="WhatsApp" inputMode="tel" value={f.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} erro={campos.whatsapp} />
        </div>
        {extra.cidade && (
          <p className="mt-3 text-xs text-slate-500">
            Endereço da Receita: {extra.logradouro}, {extra.numero} · {extra.cidade}/{extra.uf}
          </p>
        )}
        {erro && (
          <div className="mt-4">
            <Aviso>{erro}</Aviso>
          </div>
        )}
        <div className="mt-5 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
          <Botao type="button" variante="secundario" onClick={fechar} className="py-3 sm:py-2">
            Cancelar
          </Botao>
          <Botao type="button" disabled={ocupado} onClick={salvar} className="py-3 sm:py-2">
            {ocupado ? 'Salvando…' : 'Salvar e usar'}
          </Botao>
        </div>
      </div>
    </div>
  );
}
