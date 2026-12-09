'use client';

export type Perfil = 'ADMIN' | 'FINANCEIRO' | 'OPERACIONAL' | 'LEITURA';
export interface Sessao {
  token: string;
  usuario: { id: string; nome: string; email: string; perfil: Perfil };
  empresa: { id: string; nome: string };
}

const CHAVE = 'erp-nextan-sessao';

export function lerSessao(): Sessao | null {
  try {
    const s = localStorage.getItem(CHAVE);
    return s ? (JSON.parse(s) as Sessao) : null;
  } catch {
    return null;
  }
}
export const salvarSessao = (s: Sessao) => localStorage.setItem(CHAVE, JSON.stringify(s));
export const sair = () => {
  localStorage.removeItem(CHAVE);
  window.location.href = '/login';
};

export class ErroApi extends Error {
  constructor(
    message: string,
    public status: number,
    public campos: Record<string, string> = {},
  ) {
    super(message);
  }
}

/**
 * Quando a resposta nem chega da API (servidor reiniciando, fora do ar, demorou demais),
 * diz isso em vez de uma mensagem genérica, com o código para quem for investigar.
 */
function semResposta(status: number) {
  if (status === 502 || status === 503) return `O servidor do ERP não respondeu (erro ${status}). Ele pode estar reiniciando ou fora do ar: espere um minuto e tente de novo. Se continuar, veja os registros (Logs) do serviço "api" no Coolify.`;
  if (status === 504) return 'O servidor do ERP demorou demais para responder (erro 504). Tente de novo em instantes.';
  if (status === 413) return 'O que foi enviado é grande demais (erro 413).';
  if (status >= 500) return `Erro no servidor do ERP (código ${status}). Veja os registros (Logs) do serviço "api" no Coolify.`;
  return `Não foi possível concluir a operação (código ${status}).`;
}

/** Chama a API com o token da sessão e transforma erros em mensagens legíveis. */
export async function api<T = any>(caminho: string, opcoes: { metodo?: string; corpo?: unknown } = {}): Promise<T> {
  const sessao = lerSessao();
  const r = await fetch(`/api${caminho}`, {
    method: opcoes.metodo ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(sessao ? { Authorization: `Bearer ${sessao.token}` } : {}),
    },
    body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo),
  });
  if (r.status === 401 && sessao) {
    sair();
    throw new ErroApi('Sessão expirada', 401);
  }
  const dados = r.headers.get('content-type')?.includes('json') ? await r.json() : null;
  if (!r.ok) {
    // A API responde { mensagem, erros } (validação) ou { message } (erros do Nest).
    const m = dados?.message ?? dados;
    const campos: Record<string, string> = {};
    for (const e of m?.erros ?? []) campos[e.campo] = e.mensagem;
    const detalhe = Object.values(campos)[0];
    const base = typeof m === 'string' && m !== 'Internal server error' ? m : m?.mensagem;
    const texto = base ? (base === 'Dados inválidos' && detalhe ? `Confira os campos: ${detalhe}` : base) : semResposta(r.status);
    throw new ErroApi(texto, r.status, campos);
  }
  return dados as T;
}

/** Baixa um arquivo protegido (ex.: foto da OS) e devolve um endereço local para <img>. */
export async function apiArquivo(caminho: string): Promise<string> {
  const sessao = lerSessao();
  const r = await fetch(`/api${caminho}`, { headers: sessao ? { Authorization: `Bearer ${sessao.token}` } : {} });
  if (!r.ok) throw new ErroApi('Não foi possível abrir o arquivo', r.status);
  return URL.createObjectURL(await r.blob());
}

export const somenteDigitos = (v: string) => (v ?? '').replace(/\D/g, '');

export function formatarDocumento(v?: string | null) {
  const d = somenteDigitos(v ?? '');
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return v ?? '';
}

export function formatarTelefone(v?: string | null) {
  const d = somenteDigitos(v ?? '');
  if (d.length === 11) return d.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  if (d.length === 10) return d.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  return v ?? '';
}

export const formatarMoeda = (v: string | number) =>
  Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
