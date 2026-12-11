'use client';

import { Check, Plus, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Dialogo } from '@/components/Dialogo';
import { api, ErroApi, formatarMoeda } from '@/lib/api';
import { Aviso, Botao, Campo, Selecao } from './ui';

export type ItemLinha = { itemId: string | null; tipo?: 'SERVICO' | 'PRODUTO'; descricao: string; quantidade: string; valorUnitario: string };
export const LINHA_VAZIA: ItemLinha = { itemId: null, descricao: '', quantidade: '1', valorUnitario: '' };
/** Aceita "1.234,56" ou "1234.56". */
export const num = (v: string) => Number(String(v).includes(',') ? String(v).replace(/\./g, '').replace(',', '.') : v) || 0;
export const totalItens = (itens: ItemLinha[]) => itens.reduce((s, i) => s + Math.round(num(i.quantidade) * num(i.valorUnitario) * 100) / 100, 0);

type ItemCatalogo = { id: string; codigo: string; descricao: string; tipo: 'SERVICO' | 'PRODUTO'; preco: string; unidade?: string };

/** Compara sem diferenciar maiúsculas, acentos e espaços nas pontas. */
const normal = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toUpperCase();
const moeda = (v: string | number) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 });

/** Código sugerido para o cadastro rápido: as 3 primeiras letras da descrição ("Formatação" → "FOR"). */
export function sugerirCodigo(descricao: string) {
  const letras = normal(descricao).replace(/[^A-Z0-9]/g, '');
  return letras.slice(0, 3) || 'ITEM';
}

/**
 * Lista de itens (produtos/serviços) usada em OS e pedidos.
 * Cada item é uma linha só: digita a descrição, o ERP procura no cadastro e,
 * se achar, preenche o preço. Se não achar, o item segue livre, com um botão para cadastrar.
 * No celular cada item vira um cartão com todos os rótulos; no computador, uma linha.
 */
export function EditorItens({
  itens,
  onChange,
  travado = false,
  tipo,
}: {
  itens: ItemLinha[];
  onChange: (i: ItemLinha[]) => void;
  travado?: boolean;
  /** Só serviços ou só produtos: filtra a busca e marca as linhas novas. */
  tipo?: 'SERVICO' | 'PRODUTO';
}) {
  const rotulo = tipo === 'SERVICO' ? 'Serviço' : tipo === 'PRODUTO' ? 'Produto' : 'Produto ou serviço';
  const set = (n: number, c: Partial<ItemLinha>) => onChange(itens.map((i, k) => (k === n ? { ...i, ...c } : i)));
  // Rótulo sempre visível no celular; no computador só na primeira linha.
  const rot = (n: number) => (n === 0 ? '' : 'md:hidden');
  return (
    <div className="space-y-3 md:space-y-2">
      {itens.map((i, n) => (
        <div key={n} className="grid grid-cols-2 items-end gap-2 rounded-lg border border-slate-200 p-3 md:grid-cols-12 md:rounded-none md:border-0 md:p-0">
          <BuscaItem
            rotulo={rotulo}
            classeRotulo={rot(n)}
            className="col-span-2 md:col-span-7"
            tipo={tipo}
            linha={i}
            travado={travado}
            mudar={(c) => set(n, c)}
          />
          <Campo rotulo="Qtd." classeRotulo={rot(n)} inputMode="decimal" className="md:col-span-1" disabled={travado} value={i.quantidade} onChange={(e) => set(n, { quantidade: e.target.value })} />
          <Campo rotulo="Valor unitário" classeRotulo={rot(n)} inputMode="decimal" className="md:col-span-2" required disabled={travado} value={i.valorUnitario} onChange={(e) => set(n, { valorUnitario: e.target.value })} />
          <div className="py-2 text-sm font-medium md:col-span-1 md:text-right md:font-normal">{formatarMoeda(num(i.quantidade) * num(i.valorUnitario))}</div>
          {!travado ? (
            <button type="button" className="py-2 text-right text-sm text-red-700 md:col-span-1" onClick={() => onChange(itens.filter((_, k) => k !== n))}>
              Remover
            </button>
          ) : (
            <div />
          )}
        </div>
      ))}
      {!travado && (
        <button type="button" className="py-2 text-sm font-medium text-marca underline" onClick={() => onChange([...itens, { ...LINHA_VAZIA, ...(tipo ? { tipo } : {}) }])}>
          {tipo === 'SERVICO' ? '+ Adicionar serviço' : tipo === 'PRODUTO' ? '+ Adicionar produto' : '+ Adicionar item'}
        </button>
      )}
    </div>
  );
}

/**
 * Campo único de descrição com busca no cadastro.
 * - Digitou e o cadastro tem: escolhe na lista (ou, se a descrição/código bater exato, o ERP escolhe sozinho ao sair do campo).
 * - Não tem: o item fica livre e aparece "Cadastrar", que é opcional.
 */
function BuscaItem({
  rotulo,
  classeRotulo,
  className,
  tipo,
  linha,
  travado,
  mudar,
}: {
  rotulo: string;
  classeRotulo: string;
  className: string;
  tipo?: 'SERVICO' | 'PRODUTO';
  linha: ItemLinha;
  travado: boolean;
  mudar: (c: Partial<ItemLinha>) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [resultados, setResultados] = useState<ItemCatalogo[]>([]);
  const [buscou, setBuscou] = useState('');
  const [marcado, setMarcado] = useState(0);
  const [novo, setNovo] = useState(false);
  const [codigo, setCodigo] = useState('');
  const caixa = useRef<HTMLDivElement>(null);
  const texto = linha.descricao;

  // Código do item já ligado (ex.: OS aberta de novo), para mostrar o selo.
  useEffect(() => {
    if (!linha.itemId) return setCodigo('');
    if (!codigo) api(`/itens/${linha.itemId}`).then((i) => setCodigo(i.codigo)).catch(() => {});
  }, [linha.itemId]);

  useEffect(() => {
    if (!aberto || travado) return;
    const t = setTimeout(() => {
      const q = new URLSearchParams({ porPagina: '8' });
      if (tipo) q.set('tipo', tipo);
      if (texto.trim()) q.set('busca', texto.trim());
      api(`/itens?${q}`)
        .then((r) => {
          setResultados(r.dados);
          setBuscou(texto);
          setMarcado(0);
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [texto, aberto, tipo, travado]);

  useEffect(() => {
    const fora = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);

  function escolher(c: ItemCatalogo) {
    setCodigo(c.codigo);
    setAberto(false);
    mudar({ itemId: c.id, descricao: c.descricao, valorUnitario: moeda(c.preco) });
  }

  /** Ao sair do campo: se a descrição (ou o código) bate exatamente com um cadastrado, já liga. */
  function aoSair() {
    if (linha.itemId || !texto.trim() || buscou !== texto) return;
    const iguais = resultados.filter((c) => normal(c.descricao) === normal(texto) || normal(c.codigo) === normal(texto));
    if (iguais.length === 1) escolher(iguais[0]);
  }

  const podeCadastrar = !travado && !linha.itemId && texto.trim().length >= 2;
  const nomeTipo = tipo === 'SERVICO' ? 'serviço' : tipo === 'PRODUTO' ? 'produto' : 'item';

  return (
    <div className={`text-sm ${className}`} ref={caixa}>
      <span className={`mb-1 block font-medium text-slate-700 ${classeRotulo}`}>{rotulo}</span>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          aria-label={rotulo}
          required
          disabled={travado}
          value={texto}
          placeholder={`Digite o ${nomeTipo === 'item' ? 'produto ou serviço' : nomeTipo}`}
          autoComplete="off"
          onChange={(e) => {
            setCodigo('');
            mudar({ descricao: e.target.value, itemId: null });
            setAberto(true);
          }}
          onFocus={() => setAberto(true)}
          onBlur={aoSair}
          onKeyDown={(e) => {
            if (!aberto || !resultados.length) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setMarcado((m) => Math.min(m + 1, resultados.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setMarcado((m) => Math.max(m - 1, 0));
            } else if (e.key === 'Enter') {
              // Enter escolhe o item marcado, sem enviar o formulário da OS.
              e.preventDefault();
              escolher(resultados[marcado]);
            } else if (e.key === 'Escape') setAberto(false);
          }}
          className={`w-full rounded-lg border bg-white py-2 pl-9 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 disabled:bg-slate-50 ${
            linha.itemId ? 'border-marca/40 pr-20' : podeCadastrar ? 'border-slate-300 pr-28' : 'border-slate-300 pr-3'
          }`}
        />
        {linha.itemId && (
          <span className="absolute right-2 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded bg-marca-clara px-1.5 py-0.5 text-xs font-medium text-marca" title="Ligado ao cadastro">
            <Check className="h-3 w-3" aria-hidden />
            {codigo || 'cadastro'}
          </span>
        )}
        {podeCadastrar && (
          <button
            type="button"
            onClick={() => setNovo(true)}
            className="absolute right-1.5 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-md border border-marca/30 bg-white px-2 py-1 text-xs font-medium text-marca hover:bg-marca-clara"
            title={`Não está no cadastro. Cadastrar este ${nomeTipo}?`}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> Cadastrar
          </button>
        )}
        {aberto && !travado && (resultados.length > 0 || texto.trim().length >= 2) && (
          <ul className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            {resultados.map((c, k) => (
              <li key={c.id}>
                <button
                  type="button"
                  // mousedown: escolhe antes do campo perder o foco.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    escolher(c);
                  }}
                  className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-marca-clara ${k === marcado ? 'bg-marca-clara/60' : ''}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-slate-900">{c.descricao}</span>
                    <span className="block text-xs text-slate-500">
                      {c.codigo}
                      {!tipo && ` · ${c.tipo === 'SERVICO' ? 'serviço' : 'produto'}`}
                    </span>
                  </span>
                  <span className="shrink-0 text-slate-600">{formatarMoeda(Number(c.preco))}</span>
                </button>
              </li>
            ))}
            {!resultados.length && <li className="px-3 py-2 text-slate-500">Não está no cadastro. Pode seguir assim (item livre) ou cadastrar.</li>}
            {podeCadastrar && (
              <li className="border-t border-slate-100">
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setAberto(false);
                    setNovo(true);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left font-medium text-marca hover:bg-marca-clara"
                >
                  <Plus className="h-4 w-4" aria-hidden /> Cadastrar {nomeTipo === 'item' ? '' : `${nomeTipo} `}"{texto.trim()}"
                </button>
              </li>
            )}
          </ul>
        )}
      </div>
      {novo && (
        <ItemRapido
          tipo={tipo}
          descricao={texto.trim()}
          preco={linha.valorUnitario}
          fechar={() => setNovo(false)}
          salvo={(c) => {
            setNovo(false);
            escolher(c);
          }}
        />
      )}
    </div>
  );
}

/** Cadastro rápido de produto/serviço: o essencial. A parte fiscal entra pelo perfil padrão e se ajusta depois no cadastro. */
function ItemRapido({
  tipo,
  descricao,
  preco,
  fechar,
  salvo,
}: {
  tipo?: 'SERVICO' | 'PRODUTO';
  descricao: string;
  preco: string;
  fechar: () => void;
  salvo: (c: ItemCatalogo) => void;
}) {
  const sugerido = sugerirCodigo(descricao);
  const [f, setF] = useState({ tipo: tipo ?? 'SERVICO', descricao, codigo: sugerido, preco: preco || '0,00' });
  const [erro, setErro] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));

  async function salvar() {
    setErro('');
    setCampos({});
    setOcupado(true);
    try {
      // Código sugerido repetido? Tenta FOR2, FOR3... sozinho. Código digitado pela pessoa não é trocado.
      const tentativas = f.codigo === sugerido ? [sugerido, ...[2, 3, 4, 5, 6, 7, 8, 9].map((k) => `${sugerido}${k}`)] : [f.codigo];
      for (const [k, codigo] of tentativas.entries()) {
        try {
          const c = await api('/itens', { metodo: 'POST', corpo: { ...f, codigo } });
          return salvo(c);
        } catch (e) {
          if (!(e instanceof ErroApi && e.status === 409) || k === tentativas.length - 1) throw e;
        }
      }
    } catch (e: any) {
      if (e instanceof ErroApi) setCampos(e.status === 409 ? { codigo: e.message } : (e.campos ?? {}));
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo titulo={tipo === 'SERVICO' ? 'Cadastrar serviço' : tipo === 'PRODUTO' ? 'Cadastrar produto' : 'Cadastrar produto ou serviço'} aoFechar={fechar}>
      <div
        className="grid gap-4 sm:grid-cols-2"
        onKeyDown={(e) => {
          if (e.key === 'Escape') fechar();
          // Enter salva o cadastro rápido, sem enviar o formulário da tela de trás.
          if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
            e.preventDefault();
            salvar();
          }
        }}
      >
        {!tipo && (
          <Selecao rotulo="Tipo" className="sm:col-span-2" value={f.tipo} onChange={(e) => set('tipo', e.target.value)}>
            <option value="SERVICO">Serviço</option>
            <option value="PRODUTO">Produto</option>
          </Selecao>
        )}
        <Campo className="sm:col-span-2" rotulo="Descrição" autoFocus value={f.descricao} onChange={(e) => set('descricao', e.target.value)} erro={campos.descricao} />
        <Campo rotulo="Código" value={f.codigo} onChange={(e) => set('codigo', e.target.value.toUpperCase())} erro={campos.codigo} />
        <Campo rotulo="Preço" inputMode="decimal" value={f.preco} onChange={(e) => set('preco', e.target.value)} erro={campos.preco} />
      </div>
      <p className="mt-3 text-xs text-slate-500">A parte fiscal entra pelo perfil padrão. Dá para completar depois em Produtos e serviços.</p>
      {erro && (
        <div className="mt-3">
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
    </Dialogo>
  );
}
