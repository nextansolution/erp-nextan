/**
 * Módulos vendáveis do ERP. Cada empresa liga ou desliga os que contratou (só a NEXTAN altera).
 * O núcleo (clientes, produtos e serviços, relatórios, usuários e configurações) não é módulo: fica sempre ligado.
 * Módulo novo = nova linha aqui + @Modulo('id') no controller + `modulo` no item do menu (apps/web/app/(sistema)/layout.tsx).
 */
export const MODULOS = [
  { id: 'crm', nome: 'CRM', descricao: 'Funil de vendas, oportunidades e lembretes de retorno.', emBreve: true },
  { id: 'os', nome: 'Ordens de serviço', descricao: 'OS com itens, fotos, impressão, envio por e-mail e Pix.' },
  { id: 'pedidos', nome: 'Pedidos de venda', descricao: 'Pedidos com itens, aprovação e faturamento.' },
  { id: 'contratos', nome: 'Contratos', descricao: 'Mensalidades, reajuste e boleto automático.' },
  { id: 'financeiro', nome: 'Financeiro', descricao: 'Contas a receber e a pagar, cobrança, contas bancárias e meios de pagamento.' },
  { id: 'nfse', nome: 'NFS-e', descricao: 'Nota fiscal de serviço (padrão nacional).' },
  { id: 'nfe', nome: 'NF-e', descricao: 'Nota fiscal de produtos.', emBreve: true },
  { id: 'nfce', nome: 'NFC-e', descricao: 'Nota fiscal de consumidor (cupom).', emBreve: true },
  { id: 'ia', nome: 'Assistente com IA', descricao: 'Assistente que consulta o ERP e prepara ações para você confirmar.' },
  { id: 'agenda', nome: 'Agenda', descricao: 'Compromissos da equipe, marcar falando ou escrevendo e aviso no WhatsApp.' },
  { id: 'whatsapp', nome: 'WhatsApp', descricao: 'Equipe lança despesas e pede boletos pelo WhatsApp; boleto pelo WhatsApp do cliente.' },
] as const;

export type ModuloId = (typeof MODULOS)[number]['id'];
export const IDS_MODULOS = MODULOS.map((m) => m.id) as ModuloId[];
export const nomeModulo = (id: string) => MODULOS.find((m) => m.id === id)?.nome ?? id;
