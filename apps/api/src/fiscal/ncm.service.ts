import { Injectable, Logger } from '@nestjs/common';

/**
 * Tabela NCM para buscar pelo nome do produto. Baixa a tabela oficial do Siscomex
 * (Portal Único) uma vez e guarda na memória por 7 dias; se o Siscomex estiver fora,
 * pergunta à BrasilAPI.
 */
export type Ncm = { codigo: string; descricao: string; completa: string };
export type ItemSiscomex = { Codigo: string; Descricao: string; Data_Fim?: string };

const URL_SISCOMEX = 'https://portalunico.siscomex.gov.br/classif/api/publico/nomenclatura/download/json';
const URL_BRASILAPI = 'https://brasilapi.com.br/api/ncm/v1';
const CABECALHOS = { Accept: 'application/json', 'User-Agent': 'ERP-NEXTAN/1.0 (+https://nextan.com.br)' };
const SETE_DIAS = 7 * 86400000;

export const normalizar = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
const limpar = (t: string) =>
  t
    .replace(/<[^>]+>/g, '')
    .replace(/^[\s\-–]+/, '')
    .replace(/[\s.:;]+$/, '')
    .trim();
const digitos = (t: string) => t.replace(/\D/g, '');

/** Monta a descrição completa de cada NCM de 8 dígitos juntando a dos "pais" (posição, subposição...). */
export function montarTabela(lista: ItemSiscomex[]): Ncm[] {
  const hoje = new Date();
  const vigente = (i: ItemSiscomex) => {
    if (!i.Data_Fim) return true;
    const [d, m, a] = i.Data_Fim.split('/').map(Number);
    return !a || new Date(a, m - 1, d) >= hoje;
  };
  const porCodigo = new Map<string, string>();
  for (const i of lista) if (vigente(i)) porCodigo.set(digitos(i.Codigo), limpar(i.Descricao));
  const r: Ncm[] = [];
  for (const [codigo, descricao] of porCodigo) {
    if (codigo.length !== 8) continue;
    const partes: string[] = [];
    for (const n of [4, 5, 6, 7]) {
      const pai = porCodigo.get(codigo.slice(0, n));
      if (pai && !partes.includes(pai)) partes.push(pai);
    }
    if (!partes.includes(descricao)) partes.push(descricao);
    r.push({ codigo, descricao, completa: partes.join(' › ') });
  }
  return r.sort((a, b) => a.codigo.localeCompare(b.codigo));
}

export function buscarNaTabela(tabela: Ncm[], termo: string, limite = 20): Ncm[] {
  const t = normalizar(termo.trim());
  if (!t) return [];
  const so = digitos(t);
  if (so && so === t.replace(/[.\s]/g, '')) return tabela.filter((n) => n.codigo.startsWith(so)).slice(0, limite);
  const palavras = t.split(/\s+/).filter((p) => p.length >= 2);
  if (!palavras.length) return [];
  const achados = tabela.filter((n) => {
    const texto = normalizar(n.completa);
    return palavras.every((p) => texto.includes(p));
  });
  // Primeiro os que têm a palavra na própria descrição (não só no "pai").
  const pontos = (n: Ncm) => palavras.filter((p) => normalizar(n.descricao).includes(p)).length;
  return achados.sort((a, b) => pontos(b) - pontos(a) || a.codigo.localeCompare(b.codigo)).slice(0, limite);
}

@Injectable()
export class NcmService {
  private readonly log = new Logger('NCM');
  private tabela: Ncm[] | null = null;
  private carregadaEm = 0;
  private carregando: Promise<Ncm[] | null> | null = null;

  /** Trocável nos testes. */
  baixarSiscomex = async (): Promise<ItemSiscomex[]> => {
    // NCM_ARQUIVO: cópia local da tabela (servidor sem acesso ao Siscomex, ou desenvolvimento).
    if (process.env.NCM_ARQUIVO) {
      const { readFile } = await import('node:fs/promises');
      const j: any = JSON.parse(await readFile(process.env.NCM_ARQUIVO, 'utf8'));
      return j.Nomenclaturas ?? j.nomenclaturas ?? j;
    }
    const r = await fetch(URL_SISCOMEX, { headers: CABECALHOS, signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`Siscomex respondeu HTTP ${r.status}`);
    const j: any = await r.json();
    return j.Nomenclaturas ?? j.nomenclaturas ?? [];
  };
  buscarBrasilApi = async (termo: string): Promise<{ codigo: string; descricao: string }[]> => {
    const so = digitos(termo);
    const url = so.length === 8 ? `${URL_BRASILAPI}/${so}` : `${URL_BRASILAPI}?search=${encodeURIComponent(termo)}`;
    const r = await fetch(url, { headers: CABECALHOS, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return [];
    if (!r.ok) throw new Error(`BrasilAPI respondeu HTTP ${r.status}`);
    const j: any = await r.json();
    return Array.isArray(j) ? j : [j];
  };

  private async obterTabela(): Promise<Ncm[] | null> {
    if (this.tabela && Date.now() - this.carregadaEm < SETE_DIAS) return this.tabela;
    this.carregando ??= this.baixarSiscomex()
      .then((l) => {
        const t = montarTabela(l);
        if (t.length) {
          this.tabela = t;
          this.carregadaEm = Date.now();
        }
        return this.tabela;
      })
      .catch((e) => {
        this.log.warn(`Tabela NCM do Siscomex indisponível: ${e?.message ?? e}`);
        return this.tabela; // fica com a antiga, se tiver
      })
      .finally(() => (this.carregando = null));
    return this.carregando;
  }

  async buscar(termo: string): Promise<{ fonte: string; resultados: Ncm[] }> {
    const tabela = await this.obterTabela();
    if (tabela) return { fonte: 'Siscomex', resultados: buscarNaTabela(tabela, termo) };
    try {
      const l = await this.buscarBrasilApi(termo);
      return {
        fonte: 'BrasilAPI',
        resultados: l
          .map((n) => ({ codigo: digitos(String(n.codigo)), descricao: limpar(String(n.descricao ?? '')), completa: limpar(String(n.descricao ?? '')) }))
          .filter((n) => n.codigo.length === 8)
          .slice(0, 20),
      };
    } catch (e: any) {
      this.log.warn(`BrasilAPI NCM indisponível: ${e?.message ?? e}`);
      return { fonte: 'indisponivel', resultados: [] };
    }
  }

  /** Descrição de um NCM (para mostrar ao lado do código e conferir se existe). */
  async descrever(codigo: string): Promise<Ncm | null | undefined> {
    const tabela = await this.obterTabela();
    if (!tabela) return undefined; // não deu para conferir
    return tabela.find((n) => n.codigo === codigo) ?? null;
  }
}
