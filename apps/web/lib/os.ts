import type { CorSelo } from '@/components/ui';
/** Cada situação tem a sua cor, para bater o olho e saber onde a OS está. */
export const STATUS_OS: Record<string, { rotulo: string; cor: CorSelo }> = {
  ABERTA: { rotulo: 'Aberta', cor: 'celeste' },
  EM_ANDAMENTO: { rotulo: 'Em andamento', cor: 'azul' },
  AGUARDANDO: { rotulo: 'Aguardando', cor: 'amarelo' },
  CONCLUIDA: { rotulo: 'Concluída', cor: 'verde' },
  FATURADA: { rotulo: 'Faturada', cor: 'turquesa' },
  CANCELADA: { rotulo: 'Cancelada', cor: 'vermelho' },
  AGRUPADA: { rotulo: 'Agrupada', cor: 'cinza' },
};
/** Para qual situação cada OS pode ir pela tela (igual ao servidor; Faturada só pelo faturamento). */
export const TRANSICOES_OS: Record<string, string[]> = {
  ABERTA: ['EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA', 'CANCELADA'],
  EM_ANDAMENTO: ['AGUARDANDO', 'CONCLUIDA', 'CANCELADA'],
  AGUARDANDO: ['EM_ANDAMENTO', 'CONCLUIDA', 'CANCELADA'],
  CONCLUIDA: ['EM_ANDAMENTO'],
};
export const PRIORIDADE: Record<string, string> = { BAIXA: 'Baixa', NORMAL: 'Normal', ALTA: 'Alta', URGENTE: 'Urgente' };

export const STATUS_PEDIDO: Record<string, { rotulo: string; cor: 'verde' | 'vermelho' | 'cinza' | 'azul' }> = {
  ORCAMENTO: { rotulo: 'Orçamento', cor: 'azul' },
  APROVADO: { rotulo: 'Aprovado', cor: 'verde' },
  FATURADO: { rotulo: 'Faturado', cor: 'cinza' },
  CANCELADO: { rotulo: 'Cancelado', cor: 'vermelho' },
};

/** O que cada tipo de empresa muda no sistema, para o administrador escolher sabendo. */
export const SEGMENTOS: Record<string, { rotulo: string; efeito: string }> = {
  GERAL: { rotulo: 'Geral (serviços e vendas)', efeito: 'A OS mostra solicitação do cliente, serviço realizado, itens, datas, garantia e pagamento.' },
  INFORMATICA: {
    rotulo: 'Informática / assistência técnica',
    efeito: 'A OS ganha o campo Equipamentos, problema relatado e laudo técnico.',
  },
};

/** Sugestões que aparecem ao digitar (pode escrever qualquer outra). */
export const CONDICOES_PAGAMENTO = ['À vista', 'Pix', 'Dinheiro', 'Cartão de débito', 'Cartão de crédito', 'Cartão de crédito em 2x', 'Cartão de crédito em 3x', 'Boleto 30 dias', 'Faturado no contrato'];
export const EQUIPAMENTOS = ['Notebook', 'Computador (desktop)', 'All-in-one', 'Monitor', 'Impressora', 'Celular', 'Tablet', 'Roteador', 'Nobreak', 'Servidor'];

/** Data em que a garantia acaba: conta da entrega (ou da conclusão). */
export function garantiaAte(dias: number | null | undefined, base?: string | null) {
  if (dias == null || !base) return null;
  const d = new Date(base.slice(0, 10) + 'T12:00');
  d.setDate(d.getDate() + Number(dias));
  return d.toLocaleDateString('pt-BR');
}

/** Observação criada pela empresa em Configurações. */
export type CampoObservacao = { id: string; rotulo: string; emOs: boolean; emPedido: boolean; imprimir: boolean };
