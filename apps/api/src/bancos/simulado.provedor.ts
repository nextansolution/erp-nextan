import { randomUUID } from 'node:crypto';
import { CobrancaEmitida, ContextoConta, DadosEmissao, EventoPagamento, ProvedorBanco } from './provedor';

/**
 * Banco de mentira para desenvolvimento e testes. Gera dados com cara de boleto
 * e aceita um webhook simples: { id, evento: 'pago'|'cancelado', valor, data }.
 */
export class SimuladoProvedor implements ProvedorBanco {
  async emitir(_ctx: ContextoConta, d: DadosEmissao): Promise<CobrancaEmitida> {
    const id = `sim_${randomUUID()}`;
    const centavos = String(Math.round(Number(d.valor) * 100)).padStart(10, '0');
    return {
      idExterno: id,
      linhaDigitavel: `00190.00009 01234.567890 12345.678901 1 0000${centavos}`.slice(0, 54),
      codigoBarras: `0019${'0'.repeat(15)}${centavos}${'0'.repeat(15)}`.slice(0, 44),
      pixCopiaCola: `00020126580014br.gov.bcb.pix0136${id}5204000053039865405${d.valor}5802BR`,
      urlPdf: null,
    };
  }

  async cancelar(): Promise<void> {}

  lerWebhook(corpo: any): EventoPagamento | null {
    if (!corpo?.id || !corpo?.evento) return null;
    return {
      chave: `${corpo.id}:${corpo.evento}`,
      idExterno: corpo.id,
      situacao: corpo.evento === 'pago' ? 'PAGA' : corpo.evento === 'cancelado' ? 'CANCELADA' : 'OUTRO',
      valorPago: corpo.valor,
      pagoEm: corpo.data,
    };
  }
}
