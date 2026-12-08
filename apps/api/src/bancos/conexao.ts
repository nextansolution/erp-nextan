import { createPrivateKey, X509Certificate } from 'node:crypto';
import { request } from 'node:https';
import { bancoDoCatalogo } from './catalogo';

export interface Etapa {
  nome: string;
  ok: boolean;
  detalhe: string;
}
export interface ResultadoTeste {
  ok: boolean;
  etapas: Etapa[];
}

/** Pede o token ao banco com o certificado (mTLS). Trocável nos testes. */
export type PedirToken = (url: string, corpo: string, cert: string, key: string) => Promise<{ status: number; corpo: string }>;

export const pedirTokenHttps: PedirToken = (url, corpo, cert, key) =>
  new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: 'POST',
        cert,
        key,
        timeout: 15000,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(corpo) },
      },
      (res) => {
        let dados = '';
        res.on('data', (p) => (dados += p));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, corpo: dados }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('o banco não respondeu em 15 segundos')));
    req.on('error', reject);
    req.end(corpo);
  });

const data = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/** Confere o certificado e a chave sem sair do servidor. */
function conferirCertificado(cred: Record<string, string>, agora: Date): Etapa[] {
  const etapas: Etapa[] = [];
  let cert: X509Certificate | null = null;
  try {
    cert = new X509Certificate(cred.certificado);
    const vence = new Date(cert.validTo);
    const venceu = vence < agora;
    etapas.push({ nome: 'Certificado', ok: !venceu, detalhe: venceu ? `Venceu em ${data(vence)}. Gere um novo no banco.` : `Válido até ${data(vence)}.` });
  } catch {
    etapas.push({ nome: 'Certificado', ok: false, detalhe: 'Não é um certificado válido. Cole o conteúdo inteiro, de -----BEGIN CERTIFICATE----- até o fim.' });
  }
  try {
    const chave = createPrivateKey(cred.chavePrivada);
    if (cert) {
      const combina = cert.checkPrivateKey(chave);
      etapas.push({ nome: 'Chave privada', ok: combina, detalhe: combina ? 'Combina com o certificado.' : 'Não é a chave deste certificado. Confira se os dois são do mesmo ambiente.' });
    } else etapas.push({ nome: 'Chave privada', ok: true, detalhe: 'Formato válido.' });
  } catch {
    etapas.push({ nome: 'Chave privada', ok: false, detalhe: 'Não é uma chave privada válida. Cole o conteúdo inteiro, de -----BEGIN ... PRIVATE KEY----- até o fim.' });
  }
  return etapas;
}

/**
 * Testa a conexão de uma conta: confere se os campos estão preenchidos, se o
 * certificado e a chave são válidos e, quando o banco permite, pede um token de verdade.
 * Nunca devolve o token nem as credenciais.
 */
export async function testarConexao(
  provedor: string,
  ambiente: 'homologacao' | 'producao',
  cred: Record<string, string>,
  pedirToken: PedirToken = pedirTokenHttps,
  agora = new Date(),
): Promise<ResultadoTeste> {
  const banco = bancoDoCatalogo(provedor);
  if (!banco) return { ok: false, etapas: [{ nome: 'Banco', ok: false, detalhe: 'Banco desconhecido.' }] };
  if (provedor === 'SIMULADO') return { ok: true, etapas: [{ nome: 'Simulado', ok: true, detalhe: 'Conta de testes: não precisa de credenciais.' }] };
  if (provedor === 'MANUAL') return { ok: true, etapas: [{ nome: 'Manual', ok: true, detalhe: 'Conta sem integração: não há o que testar.' }] };

  const faltando = banco.campos.filter((c) => c.obrigatorio && !cred[c.chave]?.trim()).map((c) => c.rotulo);
  const etapas: Etapa[] = [
    { nome: 'Credenciais', ok: !faltando.length, detalhe: faltando.length ? `Falta preencher: ${faltando.join(', ')}.` : 'Todos os campos preenchidos.' },
  ];
  if (faltando.length) return { ok: false, etapas };

  etapas.push(...conferirCertificado(cred, agora));
  if (etapas.some((e) => !e.ok)) return { ok: false, etapas };

  if (!banco.token) {
    etapas.push({
      nome: `Conexão com o ${banco.nome}`,
      ok: true,
      detalhe: 'Os dados estão no formato certo. O teste direto com o banco entra junto com a emissão de boletos por este banco.',
    });
    return { ok: true, etapas };
  }

  const url = banco.token[ambiente];
  const corpo = new URLSearchParams({ grant_type: 'client_credentials', client_id: cred.clientId.trim() }).toString();
  try {
    const r = await pedirToken(url, corpo, cred.certificado, cred.chavePrivada);
    let token = false;
    try {
      token = !!JSON.parse(r.corpo).access_token;
    } catch {
      /* resposta fora do padrão */
    }
    const ok = r.status >= 200 && r.status < 300 && token;
    etapas.push({
      nome: `Conexão com o ${banco.nome} (${ambiente === 'producao' ? 'produção' : 'homologação'})`,
      ok,
      detalhe: ok
        ? 'O banco aceitou as credenciais.'
        : r.status === 401 || r.status === 400 || r.status === 403
          ? `O banco recusou as credenciais (código ${r.status}). Confira o Client ID e se o certificado é do mesmo ambiente.`
          : `O banco respondeu com o código ${r.status}. Tente de novo em alguns minutos.`,
    });
  } catch (e: any) {
    etapas.push({ nome: `Conexão com o ${banco.nome}`, ok: false, detalhe: `Não foi possível falar com o banco: ${e?.message ?? 'erro de rede'}.` });
  }
  return { ok: etapas.every((e) => e.ok), etapas };
}
