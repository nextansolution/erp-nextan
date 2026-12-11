import { randomUUID } from 'node:crypto';
import { request } from 'node:https';
import { CobrancaEmitida, ContextoConta, DadosEmissao, ErroBanco, EventoPagamento, ProvedorBanco, SituacaoNoBanco } from './provedor';

/**
 * Cora, Integração Direta (mTLS): toda chamada vai com o certificado e a chave privada
 * da conta, e o token sai do próprio endereço de token com o Client ID.
 * Documentação: https://developers.cora.com.br (Emissão de boleto registrado v2, Notificações).
 */
export const CORA_BASE = {
  homologacao: 'https://matls-clients.api.stage.cora.com.br',
  producao: 'https://matls-clients.api.cora.com.br',
};

export interface RespostaHttp {
  status: number;
  corpo: string;
}
/** Faz uma chamada com certificado (mTLS). Trocável nos testes. */
export type ChamarCora = (
  metodo: 'GET' | 'POST' | 'DELETE',
  url: string,
  opcoes: { cert: string; key: string; cabecalhos?: Record<string, string>; corpo?: string },
) => Promise<RespostaHttp>;

export const chamarCoraHttps: ChamarCora = (metodo, url, { cert, key, cabecalhos = {}, corpo }) =>
  new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: metodo,
        cert,
        key,
        timeout: 20000,
        headers: { Accept: 'application/json', ...cabecalhos, ...(corpo !== undefined ? { 'Content-Length': Buffer.byteLength(corpo) } : {}) },
      },
      (res) => {
        let dados = '';
        res.on('data', (p) => (dados += p));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, corpo: dados }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('a Cora não respondeu em 20 segundos')));
    req.on('error', reject);
    req.end(corpo);
  });

const centavos = (v: string | number) => Math.round(Number(v) * 100);
const reais = (c: number) => (c / 100).toFixed(2);
const soDigitos = (s?: string | null) => (s ?? '').replace(/\D/g, '');
const cab = (h: Record<string, string | string[] | undefined>, nome: string) => {
  const v = h[nome] ?? h[nome.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

/** Tira a mensagem de erro que a Cora devolveu, para mostrar na tela. */
function motivo(r: RespostaHttp) {
  try {
    const j = JSON.parse(r.corpo);
    const lista = Array.isArray(j?.errors) ? j.errors.map((e: any) => e?.message ?? e?.code ?? JSON.stringify(e)).join('; ') : '';
    const msg = lista || j?.message || j?.error_description || j?.error || '';
    if (msg) return `${msg}${j?.code ? ` (${j.code})` : ''}`;
  } catch {
    /* corpo vazio ou fora do padrão */
  }
  if (r.status === 401) return 'a Cora recusou o acesso (token ou certificado de outro ambiente)';
  return r.corpo ? r.corpo.slice(0, 300) : 'sem detalhes';
}

export class CoraProvedor implements ProvedorBanco {
  private tokens = new Map<string, { token: string; expira: number }>();

  constructor(private readonly chamar: ChamarCora = chamarCoraHttps) {}

  private base(ctx: ContextoConta) {
    return CORA_BASE[ctx.ambiente === 'producao' ? 'producao' : 'homologacao'];
  }

  private certs(ctx: ContextoConta) {
    const { clientId, certificado, chavePrivada } = ctx.credenciais;
    if (!clientId || !certificado || !chavePrivada) throw new ErroBanco('Configure a API da Cora (Client ID, certificado e chave privada) na conta bancária');
    return { cert: certificado, key: chavePrivada, clientId: clientId.trim() };
  }

  /** Token de acesso. Guardado em memória até perto de vencer. */
  private async token(ctx: ContextoConta) {
    const { cert, key, clientId } = this.certs(ctx);
    const chave = `${ctx.ambiente}:${clientId}`;
    const guardado = this.tokens.get(chave);
    if (guardado && guardado.expira > Date.now()) return guardado.token;
    const corpo = new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId }).toString();
    const r = await this.chamar('POST', `${this.base(ctx)}/token`, { cert, key, corpo, cabecalhos: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    let j: any = {};
    try {
      j = JSON.parse(r.corpo);
    } catch {
      /* tratado abaixo */
    }
    if (r.status < 200 || r.status >= 300 || !j.access_token) throw new ErroBanco(`A Cora não liberou o acesso (código ${r.status}): ${motivo(r)}`);
    const segundos = Number(j.expires_in) || 3600;
    this.tokens.set(chave, { token: j.access_token, expira: Date.now() + Math.max(segundos - 60, 30) * 1000 });
    return j.access_token as string;
  }

  /** Chamada autenticada. Se o token caiu (401), pede outro e tenta uma vez mais. */
  private async api(ctx: ContextoConta, metodo: 'GET' | 'POST' | 'DELETE', caminho: string, corpo?: object, idempotencia?: string): Promise<RespostaHttp> {
    const { cert, key, clientId } = this.certs(ctx);
    for (let tentativa = 0; tentativa < 2; tentativa++) {
      const token = await this.token(ctx);
      const r = await this.chamar(metodo, `${this.base(ctx)}${caminho}`, {
        cert,
        key,
        corpo: corpo ? JSON.stringify(corpo) : undefined,
        cabecalhos: {
          Authorization: `Bearer ${token}`,
          ...(corpo ? { 'Content-Type': 'application/json' } : {}),
          ...(idempotencia ? { 'Idempotency-Key': idempotencia } : {}),
        },
      });
      if (r.status !== 401 || tentativa === 1) return r;
      this.tokens.delete(`${ctx.ambiente}:${clientId}`);
    }
    throw new ErroBanco('inalcançável');
  }

  async emitir(ctx: ContextoConta, d: DadosEmissao): Promise<CobrancaEmitida> {
    const valor = centavos(d.valor);
    if (valor < 500) throw new ErroBanco('A Cora só emite boletos a partir de R$ 5,00');
    const e = d.pagador.endereco;
    const enderecoCompleto = e && e.logradouro && e.numero && e.bairro && e.cidade && e.uf && soDigitos(e.cep).length === 8;
    const multa = Number(d.multaPercentual);
    const juros = Number(d.jurosMesPercentual);
    const corpo = {
      code: d.referencia,
      customer: {
        name: d.pagador.nome.slice(0, 255),
        ...(d.pagador.email ? { email: d.pagador.email } : {}),
        document: { identity: soDigitos(d.pagador.documento), type: soDigitos(d.pagador.documento).length === 11 ? 'CPF' : 'CNPJ' },
        ...(enderecoCompleto
          ? {
              address: {
                street: e!.logradouro,
                number: e!.numero,
                district: e!.bairro,
                city: e!.cidade,
                state: e!.uf,
                complement: e!.complemento || 'N/A',
                zip_code: soDigitos(e!.cep),
              },
            }
          : {}),
      },
      services: [{ name: (d.descricao || 'Cobrança').slice(0, 255), amount: valor }],
      payment_terms: {
        due_date: d.vencimento,
        ...(multa > 0 ? { fine: { rate: multa } } : {}),
        ...(juros > 0 ? { interest: { rate: juros } } : {}),
      },
      payment_forms: ['BANK_SLIP', 'PIX'],
    };
    // A referência é o id da nossa cobrança (UUID): reenviar devolve o mesmo boleto, nunca cria dois.
    const r = await this.api(ctx, 'POST', '/v2/invoices', corpo, d.referencia);
    if (r.status < 200 || r.status >= 300) throw new ErroBanco(`A Cora recusou o boleto (código ${r.status}): ${motivo(r)}`);
    const j = JSON.parse(r.corpo);
    const boleto = j.payment_options?.bank_slip ?? {};
    return {
      idExterno: j.id,
      linhaDigitavel: boleto.digitable ?? null,
      codigoBarras: boleto.barcode ?? null,
      pixCopiaCola: j.pix?.emv ?? null,
      urlPdf: boleto.url ?? null,
    };
  }

  async cancelar(ctx: ContextoConta, idExterno: string): Promise<void> {
    const r = await this.api(ctx, 'DELETE', `/v2/invoices/${encodeURIComponent(idExterno)}`);
    if (r.status === 204 || r.status === 200 || r.status === 404) return;
    throw new ErroBanco(`A Cora não cancelou o boleto (código ${r.status}): ${motivo(r)}`);
  }

  /**
   * A Cora avisa com um POST sem corpo: tudo vem nos cabeçalhos
   * (webhook-event-id, webhook-event-type "invoice.PAID", webhook-resource-id "inv_...").
   * O aviso não é assinado, por isso a baixa só acontece depois de conferir o boleto na Cora.
   */
  lerWebhook(_corpo: any, cabecalhos: Record<string, string | string[] | undefined>): EventoPagamento | null {
    const tipo = (cab(cabecalhos, 'webhook-event-type') ?? '').toUpperCase();
    const id = cab(cabecalhos, 'webhook-resource-id');
    const chave = cab(cabecalhos, 'webhook-event-id');
    if (!tipo.startsWith('INVOICE.') || !id) return null;
    const gatilho = tipo.slice('INVOICE.'.length);
    const situacao = gatilho === 'PAID' ? 'PAGA' : gatilho === 'CANCELED' || gatilho === 'CANCELLED' ? 'CANCELADA' : 'OUTRO';
    return { chave: chave || `${id}:${gatilho}`, idExterno: id, situacao };
  }

  async consultar(ctx: ContextoConta, idExterno: string): Promise<SituacaoNoBanco> {
    const r = await this.api(ctx, 'GET', `/v2/invoices/${encodeURIComponent(idExterno)}`);
    if (r.status < 200 || r.status >= 300) throw new ErroBanco(`A Cora não encontrou o boleto (código ${r.status}): ${motivo(r)}`);
    const j = JSON.parse(r.corpo);
    const status = String(j.status ?? '').toUpperCase();
    const situacao = status === 'PAID' ? 'PAGA' : status === 'CANCELLED' || status === 'CANCELED' ? 'CANCELADA' : 'OUTRO';
    const pago = Number(j.total_paid) || 0;
    const pagamento = Array.isArray(j.payments) ? j.payments.find((p: any) => p?.finalized_at) : null;
    const quando = j.occurrence_date ?? pagamento?.finalized_at ?? null;
    return {
      situacao,
      valorPago: situacao === 'PAGA' && pago > 0 ? reais(pago) : undefined,
      pagoEm: situacao === 'PAGA' && quando ? String(quando).slice(0, 10) : undefined,
    };
  }

  /**
   * Cadastra na Cora o endereço que recebe os avisos de boleto pago e cancelado.
   * Se já estiver cadastrado, a Cora responde 422 e está tudo certo.
   */
  async registrarWebhook(ctx: ContextoConta, url: string): Promise<string[]> {
    const feitos: string[] = [];
    for (const gatilho of ['paid', 'canceled']) {
      const r = await this.api(ctx, 'POST', '/endpoints', { url, resource: 'invoice', trigger: gatilho }, randomUUID());
      const rotulo = gatilho === 'paid' ? 'boleto pago' : 'boleto cancelado';
      if (r.status >= 200 && r.status < 300) feitos.push(`Aviso de ${rotulo}: cadastrado.`);
      else if (r.status === 422) feitos.push(`Aviso de ${rotulo}: já estava cadastrado (ou a empresa chegou ao limite de 10 avisos na Cora).`);
      else throw new ErroBanco(`A Cora não aceitou o aviso de ${rotulo} (código ${r.status}): ${motivo(r)}`);
    }
    return feitos;
  }

  /** Só no ambiente de testes da Cora: paga o boleto de mentira. */
  async simularPagamento(ctx: ContextoConta, idExterno: string): Promise<void> {
    if (ctx.ambiente === 'producao') throw new ErroBanco('Pagamento simulado só existe na homologação da Cora');
    const r = await this.api(ctx, 'POST', '/v2/invoices/pay', { id: idExterno }, randomUUID());
    if (r.status < 200 || r.status >= 300) throw new ErroBanco(`A Cora não simulou o pagamento (código ${r.status}): ${motivo(r)}`);
  }
}
