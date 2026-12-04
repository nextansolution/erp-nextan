export const STATUS_OS: Record<string, { rotulo: string; cor: 'verde' | 'vermelho' | 'cinza' | 'azul' }> = {
  ABERTA: { rotulo: 'Aberta', cor: 'azul' },
  EM_ANDAMENTO: { rotulo: 'Em andamento', cor: 'azul' },
  AGUARDANDO: { rotulo: 'Aguardando', cor: 'cinza' },
  CONCLUIDA: { rotulo: 'Concluída', cor: 'verde' },
  FATURADA: { rotulo: 'Faturada', cor: 'verde' },
  CANCELADA: { rotulo: 'Cancelada', cor: 'vermelho' },
};
export const PRIORIDADE: Record<string, string> = { BAIXA: 'Baixa', NORMAL: 'Normal', ALTA: 'Alta', URGENTE: 'Urgente' };

export const STATUS_PEDIDO: Record<string, { rotulo: string; cor: 'verde' | 'vermelho' | 'cinza' | 'azul' }> = {
  ORCAMENTO: { rotulo: 'Orçamento', cor: 'azul' },
  APROVADO: { rotulo: 'Aprovado', cor: 'verde' },
  FATURADO: { rotulo: 'Faturado', cor: 'cinza' },
  CANCELADO: { rotulo: 'Cancelado', cor: 'vermelho' },
};
