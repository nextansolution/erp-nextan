/**
 * Formato único do que vai entrar no ERP, venha de planilha ou de backup de outro sistema.
 * Cada leitor (planilha.ts, vhsys.ts) converte para cá; o motor (motor.ts) confere e grava.
 */

/** De onde veio o registro, para mostrar na prévia ("clientes.csv, linha 12"). */
export interface Origem {
  arquivo: string;
  linha: number;
  /** Chave estável no sistema de origem ("vhsys:os:12"), para não importar duas vezes. */
  chave?: string;
  avisos: string[];
  erros: string[];
}

export interface RegPessoa extends Origem {
  nome: string;
  nomeFantasia: string | null;
  documento: string | null;
  tipoPessoa: 'PF' | 'PJ';
  ehCliente: boolean;
  ehFornecedor: boolean;
  email: string | null;
  emailCobranca: string | null;
  telefone: string | null;
  whatsapp: string | null;
  inscricaoEstadual: string | null;
  inscricaoMunicipal: string | null;
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  codigoIbge: string | null;
  situacao: 'ATIVO' | 'INATIVO';
  observacoes: string | null;
}

export interface RegItem extends Origem {
  codigo: string | null;
  descricao: string;
  tipo: 'PRODUTO' | 'SERVICO';
  unidade: string;
  preco: string;
  ncm: string | null;
  gtin: string | null;
  cest: string | null;
  codigoServico: string | null;
  ativo: boolean;
  observacoes: string | null;
}

export interface RegConta extends Origem {
  nome: string;
  agencia: string | null;
  conta: string | null;
  multaPercentual: string | null;
  ativo: boolean;
}

/** Quem é o cliente/fornecedor de um documento: pelo CPF/CNPJ ou pelo nome. */
export interface RefPessoa {
  nome: string;
  documento: string | null;
}

/** Item de contrato, OS ou pedido. Ligado ao cadastro pela descrição, se existir. */
export interface RegLinhaItem {
  descricao: string;
  quantidade: string;
  valorUnitario: string;
  tipo: 'PRODUTO' | 'SERVICO';
}

export interface RegContrato extends Origem {
  numeroOrigem: number | null;
  cliente: RefPessoa;
  descricao: string;
  dataInicio: string;
  dataFim: string | null;
  diaVencimento: number;
  periodicidade: 'MENSAL' | 'BIMESTRAL' | 'TRIMESTRAL' | 'SEMESTRAL' | 'ANUAL';
  status: 'ATIVO' | 'SUSPENSO' | 'ENCERRADO';
  itens: RegLinhaItem[];
  observacoes: string | null;
}

export interface RegLancamento extends Origem {
  tipo: 'RECEBER' | 'PAGAR';
  pessoa: RefPessoa;
  descricao: string;
  valor: string;
  vencimento: string;
  status: 'ABERTO' | 'PAGO' | 'CANCELADO';
  valorPago: string | null;
  pagoEm: string | null;
  categoria: string | null;
  documento: string | null;
  codigoBarras: string | null;
  observacoes: string | null;
  /** Nome da conta bancária no sistema antigo. */
  contaNome: string | null;
  /** A conta veio de uma OS ou de um pedido do sistema antigo (pela chave dele). */
  vinculo: { tipo: 'OS' | 'PEDIDO'; chave: string } | null;
}

export interface RegOs extends Origem {
  numeroOrigem: number | null;
  cliente: RefPessoa;
  status: 'ABERTA' | 'EM_ANDAMENTO' | 'AGUARDANDO' | 'CONCLUIDA' | 'FATURADA' | 'CANCELADA';
  orcamento: boolean;
  dataAbertura: string;
  previsao: string | null;
  solicitacao: string;
  solucao: string | null;
  equipamento: string | null;
  garantiaDias: number | null;
  desconto: string;
  condicaoPagamento: string | null;
  observacoes: string | null;
  itens: RegLinhaItem[];
}

export interface RegPedido extends Origem {
  numeroOrigem: number | null;
  cliente: RefPessoa;
  status: 'ORCAMENTO' | 'APROVADO' | 'FATURADO' | 'CANCELADO';
  data: string | null;
  previsaoEntrega: string | null;
  desconto: string;
  frete: string;
  condicaoPagamento: string | null;
  observacoes: string | null;
  itens: RegLinhaItem[];
}

/** Tudo o que um arquivo traz, já no formato do ERP. */
export interface Pacote {
  contas: RegConta[];
  pessoas: RegPessoa[];
  itens: RegItem[];
  contratos: RegContrato[];
  os: RegOs[];
  pedidos: RegPedido[];
  lancamentos: RegLancamento[];
  /** Arquivos do zip que não são importados (e por quê). */
  ignorados: { arquivo: string; motivo: string }[];
}

export const pacoteVazio = (): Pacote => ({ contas: [], pessoas: [], itens: [], contratos: [], os: [], pedidos: [], lancamentos: [], ignorados: [] });

export const origem = (arquivo: string, linha: number, chave?: string): Origem => ({ arquivo, linha, chave, avisos: [], erros: [] });
