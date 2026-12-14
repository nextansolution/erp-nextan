import { Injectable } from '@nestjs/common';
import { request } from 'node:https';
import { gunzipSync, gzipSync } from 'node:zlib';

/**
 * Conversa com a Sefin Nacional (API de emissão da NFS-e do governo).
 * Toda chamada usa o certificado A1 da empresa na conexão (mTLS).
 * Os XML vão e voltam compactados em GZip e codificados em Base64, dentro de um JSON.
 */
export const URL_SEFIN = {
  homologacao: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
  producao: 'https://sefin.nfse.gov.br/SefinNacional',
} as const;

export type Ambiente = keyof typeof URL_SEFIN;
export interface Credencial {
  certPem: string;
  chavePem: string;
}
export interface RespostaHttp {
  status: number;
  corpo: any;
}

/** Faz a requisição HTTPS. É uma classe para os testes poderem trocar por uma falsa. */
@Injectable()
export class TransporteSefin {
  enviar(ambiente: Ambiente, metodo: 'GET' | 'POST', caminho: string, cred: Credencial, corpo?: object): Promise<RespostaHttp> {
    const texto = corpo ? JSON.stringify(corpo) : undefined;
    return new Promise((resolve, reject) => {
      const req = request(
        `${URL_SEFIN[ambiente]}/${caminho}`,
        {
          method: metodo,
          cert: cred.certPem,
          key: cred.chavePem,
          timeout: 60_000,
          headers: { Accept: 'application/json', ...(texto ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(texto) } : {}) },
        },
        (res) => {
          let dados = '';
          res.setEncoding('utf8');
          res.on('data', (p) => (dados += p));
          res.on('end', () => {
            let json: any = dados;
            try {
              json = dados ? JSON.parse(dados) : {};
            } catch {
              /* resposta fora do padrão: guarda o texto */
            }
            resolve({ status: res.statusCode ?? 0, corpo: json });
          });
        },
      );
      req.on('timeout', () => req.destroy(new Error('o governo não respondeu em 60 segundos')));
      req.on('error', reject);
      req.end(texto);
    });
  }
}

/** O governo exige a declaração UTF-8 no começo do XML (erro E1229 sem ela). */
export const comDeclaracao = (xml: string) => (xml.trimStart().startsWith('<?xml') ? xml : `<?xml version="1.0" encoding="UTF-8"?>${xml}`);
export const compactar = (xml: string) => gzipSync(Buffer.from(comDeclaracao(xml), 'utf8')).toString('base64');
export const descompactar = (b64: string) => gunzipSync(Buffer.from(b64, 'base64')).toString('utf8');

/** Junta as mensagens de erro da Sefin num texto que a pessoa entenda. */
export function mensagensDeErro(r: RespostaHttp): string {
  const c = r.corpo;
  // O governo usa formatos diferentes conforme a rota: erros[], Erros[], erro[] (eventos) ou erro {}.
  const bruta = c?.erros ?? c?.Erros ?? c?.erro ?? c?.Erro ?? [];
  const lista: any[] = Array.isArray(bruta) ? bruta : [bruta];
  const textos = lista
    .map((e) => {
      if (typeof e === 'string') return e;
      const cod = e?.codigo ?? e?.Codigo;
      const desc = e?.descricao ?? e?.Descricao ?? e?.mensagem ?? e?.Mensagem;
      const comp = e?.complemento ?? e?.Complemento;
      return [cod, desc, comp].filter(Boolean).join(' - ');
    })
    .filter(Boolean);
  if (textos.length) return textos.join(' | ');
  if (r.status === 403) return 'O governo recusou o certificado digital (403). Confira se é o A1 da empresa, se está válido e se o CNPJ é o mesmo.';
  if (r.status === 401) return 'O governo não autorizou o acesso (401).';
  if (typeof c === 'string' && c.trim()) return `Resposta ${r.status}: ${c.slice(0, 300)}`;
  // Formato que não conhecemos: mostra o que veio, para não esconder a causa.
  const texto = c && typeof c === 'object' ? textoDaResposta(c) : '';
  if (texto) return `Resposta ${r.status}: ${texto}`;
  return `O governo respondeu com o código ${r.status}.`;
}

/** Junta os textos de uma resposta em formato desconhecido (sem datas e versões, que só atrapalham). */
function textoDaResposta(c: Record<string, unknown>): string {
  const ignorar = /^(tipoAmbiente|versaoAplicativo|dataHoraProcessamento)$/i;
  const partes: string[] = [];
  const andar = (v: unknown, chave?: string) => {
    if (chave && ignorar.test(chave)) return;
    if (typeof v === 'string' || typeof v === 'number') {
      if (String(v).trim()) partes.push(chave ? `${chave}: ${v}` : String(v));
    } else if (Array.isArray(v)) v.forEach((x) => andar(x));
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => andar(x, k));
  };
  andar(c);
  return partes.join(' · ').slice(0, 400);
}
