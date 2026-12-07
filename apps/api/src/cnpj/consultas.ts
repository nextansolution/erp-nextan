import { Logger } from '@nestjs/common';
import { somenteDigitos } from '../common/documento';
import { config } from '../config';

/**
 * Consulta de CNPJ e CEP em fontes públicas, uma depois da outra.
 * Algumas fontes bloqueiam ou limitam servidores (IP de datacenter, excesso de consultas);
 * se uma falhar, tenta a próxima. "Não encontrado" em uma fonte confiável encerra a busca.
 */

export interface DadosCnpj {
  tipoPessoa: 'PJ';
  documento: string;
  nome: string | null;
  nomeFantasia: string | null;
  email: string | null;
  telefone: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  codigoIbge: string | null;
  situacaoReceita: string | null;
  fonte: string;
}
export interface DadosCep {
  cep: string;
  logradouro: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
}

export type Resultado<T> = { tipo: 'ok'; dados: T } | { tipo: 'nao_encontrado' } | { tipo: 'indisponivel' };

const log = new Logger('Consultas');
const CABECALHOS = { Accept: 'application/json', 'User-Agent': 'ERP-NEXTAN/1.0 (+https://nextan.com.br)' };
const txt = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v).trim() || null);
const dig = (v: unknown) => (txt(v) ? somenteDigitos(String(v)) || null : null);

type Falha = 'nao_encontrado' | 'falhou';
async function buscar(fonte: string, url: string): Promise<any | Falha> {
  try {
    const r = await fetch(url, { headers: CABECALHOS, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return 'nao_encontrado';
    if (!r.ok) {
      log.warn(`${fonte} respondeu HTTP ${r.status}`);
      return 'falhou';
    }
    return await r.json();
  } catch (e) {
    log.warn(`${fonte} sem resposta: ${e instanceof Error ? e.message : e}`);
    return 'falhou';
  }
}

type Fonte<T> = { nome: string; url: (chave: string) => string; ler: (d: any, chave: string) => T | null };

async function emSequencia<T>(fontes: Fonte<T>[], chave: string): Promise<Resultado<T>> {
  let naoEncontrado = false;
  for (const f of fontes) {
    const d = await buscar(f.nome, f.url(chave));
    if (d === 'nao_encontrado') {
      naoEncontrado = true;
      continue; // confere na próxima fonte: algumas devolvem 404 quando estão com problema
    }
    if (d === 'falhou') continue;
    const lido = f.ler(d, chave);
    if (lido) return { tipo: 'ok', dados: lido };
    naoEncontrado = true;
  }
  return naoEncontrado ? { tipo: 'nao_encontrado' } : { tipo: 'indisponivel' };
}

const fontesCnpj = (): Fonte<DadosCnpj>[] => [
  {
    nome: 'BrasilAPI',
    url: (c) => `${config.brasilApiUrl}/cnpj/v1/${c}`,
    ler: (d, c) =>
      d?.razao_social
        ? {
            tipoPessoa: 'PJ',
            documento: c,
            nome: txt(d.razao_social),
            nomeFantasia: txt(d.nome_fantasia),
            email: txt(d.email)?.toLowerCase() ?? null,
            telefone: dig(d.ddd_telefone_1),
            cep: dig(d.cep),
            logradouro: [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(' ') || null,
            numero: txt(d.numero),
            complemento: txt(d.complemento),
            bairro: txt(d.bairro),
            cidade: txt(d.municipio),
            uf: txt(d.uf),
            codigoIbge: txt(d.codigo_municipio_ibge),
            situacaoReceita: txt(d.descricao_situacao_cadastral),
            fonte: 'BrasilAPI',
          }
        : null,
  },
  {
    nome: 'CNPJá',
    url: (c) => `${config.cnpjaUrl}/office/${c}`,
    ler: (d, c) =>
      d?.company?.name
        ? {
            tipoPessoa: 'PJ',
            documento: c,
            nome: txt(d.company.name),
            nomeFantasia: txt(d.alias),
            email: txt(d.emails?.[0]?.address)?.toLowerCase() ?? null,
            telefone: d.phones?.[0] ? dig(`${d.phones[0].area ?? ''}${d.phones[0].number ?? ''}`) : null,
            cep: dig(d.address?.zip),
            logradouro: txt(d.address?.street),
            numero: txt(d.address?.number),
            complemento: txt(d.address?.details),
            bairro: txt(d.address?.district),
            cidade: txt(d.address?.city),
            uf: txt(d.address?.state),
            codigoIbge: txt(d.address?.municipality),
            situacaoReceita: txt(d.status?.text),
            fonte: 'CNPJá',
          }
        : null,
  },
  {
    nome: 'CNPJ.ws',
    url: (c) => `${config.cnpjWsUrl}/cnpj/${c}`,
    ler: (d, c) => {
      const e = d?.estabelecimento;
      if (!d?.razao_social || !e) return null;
      return {
        tipoPessoa: 'PJ',
        documento: c,
        nome: txt(d.razao_social),
        nomeFantasia: txt(e.nome_fantasia),
        email: txt(e.email)?.toLowerCase() ?? null,
        telefone: e.telefone1 ? dig(`${e.ddd1 ?? ''}${e.telefone1}`) : null,
        cep: dig(e.cep),
        logradouro: [e.tipo_logradouro, e.logradouro].filter(Boolean).join(' ') || null,
        numero: txt(e.numero),
        complemento: txt(e.complemento),
        bairro: txt(e.bairro),
        cidade: txt(e.cidade?.nome),
        uf: txt(e.estado?.sigla),
        codigoIbge: txt(e.cidade?.ibge_id),
        situacaoReceita: txt(e.situacao_cadastral),
        fonte: 'CNPJ.ws',
      };
    },
  },
];

const fontesCep = (): Fonte<DadosCep>[] => [
  {
    nome: 'BrasilAPI CEP',
    url: (c) => `${config.brasilApiUrl}/cep/v2/${c}`,
    ler: (d, c) => (d?.city ? { cep: c, logradouro: txt(d.street), bairro: txt(d.neighborhood), cidade: txt(d.city), uf: txt(d.state) } : null),
  },
  {
    nome: 'ViaCEP',
    url: (c) => `${config.viaCepUrl}/${c}/json/`,
    // ViaCEP responde 200 com { erro: true } quando o CEP não existe.
    ler: (d, c) => (d && !d.erro && d.localidade ? { cep: c, logradouro: txt(d.logradouro), bairro: txt(d.bairro), cidade: txt(d.localidade), uf: txt(d.uf) } : null),
  },
];

export const consultarCnpj = (cnpj: string) => emSequencia(fontesCnpj(), cnpj);
export const consultarCep = (cep: string) => emSequencia(fontesCep(), cep);
