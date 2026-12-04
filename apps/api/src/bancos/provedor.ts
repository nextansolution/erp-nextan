/**
 * Camada única de bancos. Cora, C6 e o futuro banco próprio implementam esta
 * interface; o resto do sistema não sabe qual banco está do outro lado.
 */
export interface DadosEmissao {
  /** Nosso id da cobrança: vai como referência para o banco (idempotência). */
  referencia: string;
  valor: string;
  vencimento: string;
  descricao: string;
  multaPercentual: string;
  jurosMesPercentual: string;
  pagador: {
    nome: string;
    documento: string;
    email?: string | null;
    endereco?: { cep?: string | null; logradouro?: string | null; numero?: string | null; complemento?: string | null; bairro?: string | null; cidade?: string | null; uf?: string | null };
  };
}

export interface CobrancaEmitida {
  idExterno: string;
  linhaDigitavel?: string | null;
  codigoBarras?: string | null;
  pixCopiaCola?: string | null;
  urlPdf?: string | null;
}

export interface EventoPagamento {
  /** Chave única do evento (para não processar duas vezes). */
  chave: string;
  idExterno: string;
  situacao: 'PAGA' | 'CANCELADA' | 'OUTRO';
  valorPago?: string;
  pagoEm?: string;
}

export interface ContextoConta {
  credenciais: Record<string, string>;
  ambiente: 'homologacao' | 'producao';
}

export interface ProvedorBanco {
  emitir(ctx: ContextoConta, d: DadosEmissao): Promise<CobrancaEmitida>;
  cancelar(ctx: ContextoConta, idExterno: string): Promise<void>;
  /** Traduz o corpo do webhook do banco. Devolve null se o evento não interessa. */
  lerWebhook(corpo: any, cabecalhos: Record<string, string | string[] | undefined>): EventoPagamento | null;
}

export class ErroBanco extends Error {}
