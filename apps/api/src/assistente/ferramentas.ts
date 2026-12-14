import type Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';

/**
 * Ferramentas que o Claude pode usar no assistente do ERP.
 *
 * - As de CONSULTA rodam direto, sempre dentro da empresa do usuário logado (RLS).
 * - As de PROPOSTA não gravam nada: só montam uma ação que aparece na tela com
 *   o botão "Confirmar". Quem executa é o próprio usuário, pela rota normal do ERP,
 *   com o perfil dele (regra: IA nunca age sem confirmação humana).
 */

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD');
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora no formato HH:MM');

export const entradas = {
  resumo_financeiro: z.object({ mes: z.string().regex(/^\d{4}-\d{2}$/).optional() }),
  fluxo_caixa: z.object({ de: dataIso.optional(), ate: dataIso.optional(), agrupar: z.enum(['dia', 'semana', 'mes']).optional() }),
  inadimplencia: z.object({}),
  totais_agrupados: z.object({
    tipo: z.enum(['RECEBER', 'PAGAR']),
    por: z.enum(['categoria', 'pessoa', 'mes']),
    situacao: z.enum(['TODOS', 'ABERTO', 'VENCIDO', 'PAGO']).optional(),
    de: dataIso.optional(),
    ate: dataIso.optional(),
  }),
  buscar_pessoas: z.object({
    busca: z.string().trim().max(100).optional(),
    papel: z.enum(['cliente', 'fornecedor', 'vendedor', 'tecnico']).optional(),
    situacao: z.enum(['ATIVO', 'INATIVO', 'INADIMPLENTE']).optional(),
  }),
  listar_lancamentos: z.object({
    tipo: z.enum(['RECEBER', 'PAGAR']),
    status: z.enum(['ABERTO', 'PAGO', 'CANCELADO', 'VENCIDO']).optional(),
    pessoaId: z.uuid().optional(),
    de: dataIso.optional(),
    ate: dataIso.optional(),
    busca: z.string().trim().max(100).optional(),
  }),
  listar_contratos: z.object({
    clienteId: z.uuid().optional(),
    status: z.enum(['ATIVO', 'SUSPENSO', 'ENCERRADO']).optional(),
    busca: z.string().trim().max(100).optional(),
  }),
  listar_os: z.object({
    status: z.enum(['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA', 'FATURADA', 'CANCELADA', 'AGRUPADA', 'EM_ABERTO']).optional(),
    clienteId: z.uuid().optional(),
    busca: z.string().trim().max(100).optional(),
  }),
  listar_pedidos: z.object({
    status: z.enum(['ORCAMENTO', 'APROVADO', 'FATURADO', 'CANCELADO']).optional(),
    clienteId: z.uuid().optional(),
    busca: z.string().trim().max(100).optional(),
  }),
  propor_baixa: z.object({
    lancamentoId: z.uuid(),
    valorPago: z.number().positive().optional(),
    pagoEm: dataIso.optional(),
    motivo: z.string().trim().min(3).max(300),
  }),
  propor_conta_pagar: z.object({
    pessoaId: z.uuid(),
    descricao: z.string().trim().min(2).max(300),
    valor: z.number().positive(),
    vencimento: dataIso,
    categoria: z.string().trim().max(80).optional(),
    parcelas: z.number().int().min(1).max(60).optional(),
    motivo: z.string().trim().min(3).max(300),
  }),
  propor_despesa: z.object({
    descricao: z.string().trim().min(2).max(300),
    valor: z.number().positive(),
    data: dataIso,
    pago: z.boolean(),
    fornecedorId: z.uuid().optional(),
    categoria: z.string().trim().max(80).optional(),
    codigoBarras: z.string().trim().max(80).optional(),
    documento: z.string().trim().max(60).optional(),
    motivo: z.string().trim().min(3).max(300),
  }),
  propor_envio_boleto: z.object({
    lancamentoId: z.uuid(),
    canal: z.enum(['whatsapp', 'email']),
    motivo: z.string().trim().min(3).max(300),
  }),
  listar_compromissos: z.object({
    de: dataIso.optional(),
    ate: dataIso.optional(),
    de_quem: z.enum(['meus', 'todos']).optional(),
    busca: z.string().trim().max(100).optional(),
  }),
  propor_compromisso: z.object({
    titulo: z.string().trim().min(2).max(200),
    data: dataIso,
    hora: hora.optional(),
    horaFim: hora.optional(),
    diaInteiro: z.boolean().optional(),
    local: z.string().trim().max(200).optional(),
    descricao: z.string().trim().max(2000).optional(),
    pessoaId: z.uuid().optional(),
    responsavelId: z.uuid().optional(),
    avisoMinutos: z.number().int().min(0).max(10080).optional(),
    semAviso: z.boolean().optional(),
    motivo: z.string().trim().min(3).max(300),
  }),
  propor_remarcar_compromisso: z.object({
    compromissoId: z.uuid(),
    data: dataIso,
    hora: hora.optional(),
    horaFim: hora.optional(),
    motivo: z.string().trim().min(3).max(300),
  }),
  propor_desmarcar_compromisso: z.object({
    compromissoId: z.uuid(),
    motivo: z.string().trim().min(3).max(300),
  }),
  listar_usuarios: z.object({}),
} as const;

export type NomeFerramenta = keyof typeof entradas;
/** Ferramentas do módulo Agenda (somem quando a empresa não tem a agenda ligada). */
export const FERRAMENTAS_AGENDA: NomeFerramenta[] = ['listar_compromissos', 'propor_compromisso', 'propor_remarcar_compromisso', 'propor_desmarcar_compromisso'];

export const PROPOSTAS: NomeFerramenta[] = [
  'propor_baixa',
  'propor_conta_pagar',
  'propor_despesa',
  'propor_envio_boleto',
  'propor_compromisso',
  'propor_remarcar_compromisso',
  'propor_desmarcar_compromisso',
];

const str = (description: string, extra: object = {}) => ({ type: 'string', description, ...extra });
const data = (description: string) => str(`${description} (AAAA-MM-DD)`);
const uuid = (description: string) => str(`${description} (uuid)`);
const enumeracao = (description: string, valores: readonly string[]) => str(description, { enum: valores });
const objeto = (properties: Record<string, object>, required: string[] = []) => ({
  type: 'object' as const,
  properties,
  required,
  additionalProperties: false,
});

export const definicoes: Anthropic.Tool[] = [
  {
    name: 'resumo_financeiro',
    description:
      'Resumo do financeiro da empresa: a receber e a pagar em aberto, vencido, o que vence nos próximos 7 dias, previsto e realizado no mês, inadimplentes e resultado do mês. Use para perguntas gerais como "como está o caixa" ou "quanto tenho a receber".',
    input_schema: objeto({ mes: str('Mês de referência no formato AAAA-MM. Omitir = mês atual.') }),
  },
  {
    name: 'fluxo_caixa',
    description: 'Fluxo de caixa por período: entradas e saídas realizadas e previstas, saldo e saldo acumulado, mais o total em atraso.',
    input_schema: objeto({
      de: data('Início'),
      ate: data('Fim'),
      agrupar: enumeracao('Agrupamento dos períodos', ['dia', 'semana', 'mes']),
    }),
  },
  {
    name: 'inadimplencia',
    description: 'Clientes com cobranças vencidas e não pagas, por cliente e por faixa de atraso, com percentual da carteira.',
    input_schema: objeto({}),
  },
  {
    name: 'totais_agrupados',
    description: 'Soma do a receber ou do a pagar agrupada por categoria, por pessoa (cliente/fornecedor) ou por mês.',
    input_schema: objeto(
      {
        tipo: enumeracao('RECEBER ou PAGAR', ['RECEBER', 'PAGAR']),
        por: enumeracao('Agrupar por', ['categoria', 'pessoa', 'mes']),
        situacao: enumeracao('Filtro de situação', ['TODOS', 'ABERTO', 'VENCIDO', 'PAGO']),
        de: data('Vencimento a partir de'),
        ate: data('Vencimento até'),
      },
      ['tipo', 'por'],
    ),
  },
  {
    name: 'buscar_pessoas',
    description: 'Busca clientes, fornecedores, vendedores e técnicos por nome, nome fantasia, e-mail ou CPF/CNPJ. Devolve o id, necessário para filtrar outras consultas.',
    input_schema: objeto({
      busca: str('Texto a procurar'),
      papel: enumeracao('Só clientes, fornecedores, vendedores ou técnicos', ['cliente', 'fornecedor', 'vendedor', 'tecnico']),
      situacao: enumeracao('Situação do cadastro', ['ATIVO', 'INATIVO', 'INADIMPLENTE']),
    }),
  },
  {
    name: 'listar_lancamentos',
    description: 'Lista contas a receber (RECEBER) ou a pagar (PAGAR), com o boleto/Pix quando houver. Até 30 itens, mais o total e a soma de todos os que batem com o filtro.',
    input_schema: objeto(
      {
        tipo: enumeracao('RECEBER ou PAGAR', ['RECEBER', 'PAGAR']),
        status: enumeracao('Situação', ['ABERTO', 'PAGO', 'CANCELADO', 'VENCIDO']),
        pessoaId: uuid('Id do cliente ou fornecedor (use buscar_pessoas antes)'),
        de: data('Vencimento a partir de'),
        ate: data('Vencimento até'),
        busca: str('Texto na descrição, documento ou nome da pessoa'),
      },
      ['tipo'],
    ),
  },
  {
    name: 'listar_contratos',
    description: 'Lista contratos de mensalidade, com cliente, valor, dia de vencimento e situação.',
    input_schema: objeto({
      clienteId: uuid('Id do cliente'),
      status: enumeracao('Situação', ['ATIVO', 'SUSPENSO', 'ENCERRADO']),
      busca: str('Texto a procurar'),
    }),
  },
  {
    name: 'listar_os',
    description: 'Lista ordens de serviço. EM_ABERTO traz todas que não foram concluídas, faturadas nem canceladas.',
    input_schema: objeto({
      status: enumeracao('Situação', ['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA', 'FATURADA', 'CANCELADA', 'AGRUPADA', 'EM_ABERTO']),
      clienteId: uuid('Id do cliente'),
      busca: str('Texto a procurar'),
    }),
  },
  {
    name: 'listar_pedidos',
    description: 'Lista pedidos de venda e orçamentos.',
    input_schema: objeto({
      status: enumeracao('Situação', ['ORCAMENTO', 'APROVADO', 'FATURADO', 'CANCELADO']),
      clienteId: uuid('Id do cliente'),
      busca: str('Texto a procurar'),
    }),
  },
  {
    name: 'propor_baixa',
    description:
      'PROPÕE registrar o pagamento (baixa) de um lançamento a receber ou a pagar. NÃO grava nada: aparece um botão para o usuário conferir e confirmar. Use só quando o usuário pedir para dar baixa, com o id obtido em listar_lancamentos.',
    input_schema: objeto(
      {
        lancamentoId: uuid('Id do lançamento'),
        valorPago: { type: 'number', description: 'Valor pago. Omitir = valor do lançamento.' },
        pagoEm: data('Data do pagamento. Omitir = hoje.'),
        motivo: str('Resumo curto do que será feito, mostrado ao usuário'),
      },
      ['lancamentoId', 'motivo'],
    ),
  },
  {
    name: 'propor_conta_pagar',
    description:
      'PROPÕE lançar uma conta a pagar para um fornecedor. NÃO grava nada: aparece um botão para o usuário conferir e confirmar. Use buscar_pessoas antes para achar o id do fornecedor.',
    input_schema: objeto(
      {
        pessoaId: uuid('Id do fornecedor'),
        descricao: str('Descrição da conta'),
        valor: { type: 'number', description: 'Valor de cada parcela, em reais' },
        vencimento: data('Vencimento da 1ª parcela'),
        categoria: str('Categoria (ex.: Aluguel, Energia)'),
        parcelas: { type: 'integer', description: 'Quantidade de parcelas mensais. Omitir = 1.' },
        motivo: str('Resumo curto do que será feito, mostrado ao usuário'),
      },
      ['pessoaId', 'descricao', 'valor', 'vencimento', 'motivo'],
    ),
  },
  {
    name: 'propor_despesa',
    description:
      'PROPÕE lançar uma despesa do dia a dia: algo já pago (gasolina, almoço, estacionamento, compra no cartão) ou um boleto/conta a pagar recebido (foto ou PDF). NÃO grava nada: o usuário confere e confirma. Sem fornecedor cadastrado, deixe fornecedorId vazio (vai para "Despesas diversas"). Prefira esta ferramenta a propor_conta_pagar para gastos avulsos.',
    input_schema: objeto(
      {
        descricao: str('Descrição curta, ex.: "Gasolina", "Almoço com cliente"'),
        valor: { type: 'number', description: 'Valor em reais' },
        data: data('Dia do gasto, se já foi pago; vencimento, se ainda vai pagar. "Hoje" = a data de hoje.'),
        pago: { type: 'boolean', description: 'true = já foi pago (despesa feita); false = ainda vai pagar (boleto, conta)' },
        fornecedorId: uuid('Id do fornecedor, se ele estiver cadastrado (use buscar_pessoas com papel fornecedor)'),
        categoria: str('Categoria, ex.: Combustível, Alimentação, Transporte, Material, Energia'),
        codigoBarras: str('Linha digitável ou código de barras do boleto, só os números'),
        documento: str('Número da nota ou do documento, se houver'),
        motivo: str('Resumo curto do que será feito, mostrado ao usuário'),
      },
      ['descricao', 'valor', 'data', 'pago', 'motivo'],
    ),
  },
  {
    name: 'propor_envio_boleto',
    description:
      'PROPÕE enviar ao cliente o boleto/Pix já emitido de uma conta a receber, por WhatsApp ou e-mail. NÃO envia nada: o usuário confere e confirma. Use listar_lancamentos (tipo RECEBER, status ABERTO ou VENCIDO) para achar a conta; ela precisa ter boleto emitido. Se houver mais de uma conta em aberto do cliente e o pedido não disser qual, pergunte antes.',
    input_schema: objeto(
      {
        lancamentoId: uuid('Id da conta a receber'),
        canal: enumeracao('Por onde enviar. Pedido feito pelo WhatsApp e sem canal dito = whatsapp.', ['whatsapp', 'email']),
        motivo: str('Resumo curto do que será feito, mostrado ao usuário'),
      },
      ['lancamentoId', 'canal', 'motivo'],
    ),
  },
  {
    name: 'listar_compromissos',
    description:
      'Lista os compromissos da agenda (reuniões, visitas) num período, com id, dia, horário, responsável, cliente e local. Use para "o que tenho amanhã?", e para achar o id antes de remarcar ou desmarcar.',
    input_schema: objeto({
      de: data('Início do período. Omitir = hoje.'),
      ate: data('Fim do período. Omitir = 7 dias a partir do início.'),
      de_quem: enumeracao('Só os compromissos de quem está falando (meus) ou de toda a equipe (todos). Omitir = todos.', ['meus', 'todos']),
      busca: str('Texto no assunto, local ou nome do cliente'),
    }),
  },
  {
    name: 'listar_usuarios',
    description: 'Lista os usuários (equipe) da empresa com o id, para marcar um compromisso para outra pessoa ("marca para o João").',
    input_schema: objeto({}),
  },
  {
    name: 'propor_compromisso',
    description:
      'PROPÕE marcar um compromisso na agenda (reunião, visita, ligação, lembrete). NÃO grava nada: o usuário confere e confirma. Converta "amanhã", "sexta", "semana que vem", "daqui a 2 horas" em data e hora a partir de hoje. Sem hora dita e sem ser de dia inteiro, pergunte a hora antes. O responsável padrão é quem está falando. O aviso padrão no WhatsApp é 30 minutos antes.',
    input_schema: objeto(
      {
        titulo: str('Assunto curto, ex.: "Reunião com a Padaria Pão Bom", "Visita técnica"'),
        data: data('Dia do compromisso'),
        hora: str('Hora de início HH:MM (24 h). Omitir só se for de dia inteiro.'),
        horaFim: str('Hora de término HH:MM. Omitir = 1 hora de duração.'),
        diaInteiro: { type: 'boolean', description: 'true quando não tem hora (ex.: "dia 15 é o aniversário da empresa")' },
        local: str('Onde (endereço, "online", "no cliente")'),
        descricao: str('Observações, pauta'),
        pessoaId: uuid('Id do cliente/fornecedor envolvido (use buscar_pessoas)'),
        responsavelId: uuid('Id do usuário que vai ao compromisso, se não for quem está falando (use listar_usuarios)'),
        avisoMinutos: { type: 'integer', description: 'Minutos antes para avisar no WhatsApp (ex.: 60 = 1 hora, 1440 = 1 dia). Omitir = 30.' },
        semAviso: { type: 'boolean', description: 'true se a pessoa pediu para não avisar' },
        motivo: str('Resumo curto do que será feito, mostrado ao usuário'),
      },
      ['titulo', 'data', 'motivo'],
    ),
  },
  {
    name: 'propor_remarcar_compromisso',
    description: 'PROPÕE mudar o dia/horário de um compromisso que já está na agenda (use listar_compromissos para achar o id). NÃO grava nada: o usuário confirma.',
    input_schema: objeto(
      {
        compromissoId: uuid('Id do compromisso'),
        data: data('Novo dia'),
        hora: str('Nova hora de início HH:MM. Omitir = dia inteiro.'),
        horaFim: str('Nova hora de término HH:MM. Omitir = mantém a duração.'),
        motivo: str('Resumo curto do que será feito, mostrado ao usuário'),
      },
      ['compromissoId', 'data', 'motivo'],
    ),
  },
  {
    name: 'propor_desmarcar_compromisso',
    description: 'PROPÕE desmarcar (cancelar) um compromisso da agenda (use listar_compromissos para achar o id). NÃO grava nada: o usuário confirma.',
    input_schema: objeto({ compromissoId: uuid('Id do compromisso'), motivo: str('Resumo curto do que será feito, mostrado ao usuário') }, ['compromissoId', 'motivo']),
  },
].map((t) => ({ ...t, strict: true }));
