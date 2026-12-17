/**
 * Migrador de dados: o que dá para importar e os campos de cada tipo.
 * `nomes` são títulos de coluna comuns em outros sistemas (VHSYS, Omie, Bling, Conta Azul, Tiny,
 * planilhas), já sem acento e em minúsculas; servem para o mapeamento automático sem IA e de
 * dica para a IA.
 */
export const TIPOS_MIGRACAO = ['PESSOAS', 'ITENS', 'RECEBER', 'PAGAR'] as const;
export type TipoMigracao = (typeof TIPOS_MIGRACAO)[number];

export interface CampoMigracao {
  id: string;
  rotulo: string;
  obrigatorio?: boolean;
  /** Explicação curta (aparece na tela e vai para a IA). */
  dica?: string;
  nomes: string[];
}

const PESSOAS: CampoMigracao[] = [
  { id: 'nome', rotulo: 'Nome / razão social', obrigatorio: true, nomes: ['nome', 'razao social', 'nome razao social', 'razao', 'cliente', 'fornecedor', 'nome do cliente', 'nome completo', 'contato'] },
  { id: 'nomeFantasia', rotulo: 'Nome fantasia', nomes: ['fantasia', 'nome fantasia', 'apelido'] },
  { id: 'documento', rotulo: 'CPF/CNPJ', nomes: ['cpf', 'cnpj', 'cpf cnpj', 'cpf/cnpj', 'cnpj/cpf', 'documento', 'cpf ou cnpj', 'cnpj cpf'] },
  { id: 'tipoPessoa', rotulo: 'Tipo de pessoa (física/jurídica)', dica: 'F/J, PF/PJ, Física/Jurídica', nomes: ['tipo pessoa', 'tipo de pessoa', 'pessoa', 'fisica juridica', 'tipo'] },
  { id: 'papel', rotulo: 'Cliente ou fornecedor', dica: 'Texto como "Cliente", "Fornecedor" ou "Ambos"', nomes: ['categoria', 'tipo cadastro', 'tipo de cadastro', 'perfil', 'classificacao', 'cliente/fornecedor'] },
  { id: 'email', rotulo: 'E-mail', nomes: ['email', 'e-mail', 'e mail', 'email principal', 'mail', 'correio eletronico'] },
  { id: 'emailCobranca', rotulo: 'E-mail de cobrança', nomes: ['email cobranca', 'email financeiro', 'email nfe', 'email nf', 'email boleto'] },
  { id: 'telefone', rotulo: 'Telefone', nomes: ['telefone', 'fone', 'tel', 'telefone 1', 'telefone comercial', 'fone 1', 'telefone fixo'] },
  { id: 'whatsapp', rotulo: 'Celular / WhatsApp', nomes: ['celular', 'whatsapp', 'whats', 'telefone celular', 'fone celular', 'celular 1'] },
  { id: 'inscricaoEstadual', rotulo: 'Inscrição estadual', nomes: ['ie', 'inscricao estadual', 'insc estadual', 'rg ie', 'rg/ie'] },
  { id: 'inscricaoMunicipal', rotulo: 'Inscrição municipal', nomes: ['im', 'inscricao municipal', 'insc municipal'] },
  { id: 'cep', rotulo: 'CEP', nomes: ['cep'] },
  { id: 'logradouro', rotulo: 'Endereço (rua)', nomes: ['endereco', 'logradouro', 'rua', 'end'] },
  { id: 'numero', rotulo: 'Número', nomes: ['numero', 'n', 'nro', 'num'] },
  { id: 'complemento', rotulo: 'Complemento', nomes: ['complemento', 'compl'] },
  { id: 'bairro', rotulo: 'Bairro', nomes: ['bairro'] },
  { id: 'cidade', rotulo: 'Cidade', nomes: ['cidade', 'municipio'] },
  { id: 'uf', rotulo: 'UF', nomes: ['uf', 'estado'] },
  { id: 'situacao', rotulo: 'Situação (ativo/inativo)', nomes: ['situacao', 'status', 'ativo'] },
  { id: 'observacoes', rotulo: 'Observações', nomes: ['observacoes', 'observacao', 'obs', 'anotacoes'] },
];

const ITENS: CampoMigracao[] = [
  { id: 'codigo', rotulo: 'Código', dica: 'Sem código, o ERP numera sozinho', nomes: ['codigo', 'cod', 'codigo interno', 'sku', 'referencia', 'ref', 'id produto', 'codigo produto'] },
  { id: 'descricao', rotulo: 'Descrição', obrigatorio: true, nomes: ['descricao', 'nome', 'produto', 'servico', 'nome do produto', 'descricao do produto', 'item'] },
  { id: 'tipo', rotulo: 'Produto ou serviço', dica: 'Texto como "Produto"/"Serviço"; sem coluna, vale o padrão escolhido', nomes: ['tipo', 'tipo item', 'tipo produto', 'produto servico', 'produto/servico'] },
  { id: 'unidade', rotulo: 'Unidade', nomes: ['unidade', 'un', 'und', 'unid', 'unidade medida', 'unidade de medida'] },
  { id: 'preco', rotulo: 'Preço de venda', nomes: ['preco', 'preco venda', 'preco de venda', 'valor', 'valor venda', 'valor unitario', 'preco unitario'] },
  { id: 'ncm', rotulo: 'NCM', nomes: ['ncm', 'classificacao fiscal'] },
  { id: 'gtin', rotulo: 'Código de barras (GTIN/EAN)', nomes: ['gtin', 'ean', 'codigo de barras', 'cod barras', 'codigo barras'] },
  { id: 'cest', rotulo: 'CEST', nomes: ['cest'] },
  { id: 'codigoServico', rotulo: 'Código do serviço (LC 116)', nomes: ['codigo servico', 'item lista servico', 'lc 116', 'codigo do servico', 'cod servico'] },
  { id: 'situacao', rotulo: 'Situação (ativo/inativo)', nomes: ['situacao', 'status', 'ativo'] },
  { id: 'observacoes', rotulo: 'Observações', nomes: ['observacoes', 'observacao', 'obs', 'descricao complementar'] },
];

const lancamento = (quem: 'Cliente' | 'Fornecedor'): CampoMigracao[] => [
  { id: 'pessoaNome', rotulo: quem, obrigatorio: true, dica: 'Achado no cadastro pelo CPF/CNPJ ou pelo nome; se não existir, é cadastrado', nomes: [quem.toLowerCase(), 'nome', 'razao social', 'sacado', 'pagador', 'favorecido', 'nome do cliente', 'nome do fornecedor', 'contato'] },
  { id: 'pessoaDocumento', rotulo: `CPF/CNPJ do ${quem.toLowerCase()}`, nomes: ['cpf', 'cnpj', 'cpf cnpj', 'cpf/cnpj', 'cnpj/cpf', 'documento do cliente', 'documento cliente'] },
  { id: 'descricao', rotulo: 'Descrição', dica: 'Sem coluna, vira "Importado do sistema anterior"', nomes: ['descricao', 'historico', 'referente', 'referencia', 'observacao lancamento'] },
  { id: 'valor', rotulo: 'Valor', obrigatorio: true, nomes: ['valor', 'valor total', 'valor parcela', 'valor original', 'valor bruto', 'total'] },
  { id: 'vencimento', rotulo: 'Vencimento', obrigatorio: true, nomes: ['vencimento', 'data vencimento', 'data de vencimento', 'dt vencimento', 'vence em', 'venc'] },
  { id: 'situacao', rotulo: 'Situação (aberto/pago)', dica: 'Texto como "Pago", "Quitado", "Em aberto", "Cancelado"', nomes: ['situacao', 'status', 'pago', 'quitado'] },
  { id: 'valorPago', rotulo: 'Valor pago', nomes: ['valor pago', 'valor recebido', 'valor liquidado', 'total pago'] },
  { id: 'pagoEm', rotulo: 'Data do pagamento', nomes: ['data pagamento', 'data de pagamento', 'pago em', 'data recebimento', 'data de recebimento', 'data baixa', 'data liquidacao', 'dt pagamento'] },
  { id: 'categoria', rotulo: 'Categoria', nomes: ['categoria', 'plano de contas', 'conta', 'centro de custo', 'classificacao'] },
  { id: 'documento', rotulo: 'Nº do documento', nomes: ['documento', 'n documento', 'numero documento', 'nota', 'nota fiscal', 'n nota', 'numero', 'nosso numero'] },
  { id: 'codigoBarras', rotulo: 'Linha digitável / código de barras', nomes: ['linha digitavel', 'codigo de barras', 'cod barras'] },
  { id: 'observacoes', rotulo: 'Observações', nomes: ['observacoes', 'observacao', 'obs'] },
];

export const CAMPOS: Record<TipoMigracao, CampoMigracao[]> = {
  PESSOAS,
  ITENS,
  RECEBER: lancamento('Cliente'),
  PAGAR: lancamento('Fornecedor'),
};

export const NOMES_TIPOS: Record<TipoMigracao, string> = {
  PESSOAS: 'Clientes e fornecedores',
  ITENS: 'Produtos e serviços',
  RECEBER: 'Contas a receber',
  PAGAR: 'Contas a pagar',
};

/** Sistemas de onde os clientes costumam vir. Só ajuda a IA a entender os títulos das colunas. */
export const SISTEMAS = ['VHSYS', 'Omie', 'Bling', 'Conta Azul', 'Tiny', 'Granatum', 'Nibo', 'Excel / planilha própria', 'Outro'] as const;
