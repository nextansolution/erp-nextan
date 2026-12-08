/**
 * Tabelas fiscais usadas no cadastro (códigos oficiais da NF-e).
 * As descrições são curtas, em linguagem simples, para o usuário escolher.
 */
export type Opcao = { codigo: string; descricao: string };

export const REGIMES: (Opcao & { crt: string })[] = [
  { codigo: 'MEI', crt: '4', descricao: 'MEI' },
  { codigo: 'SIMPLES', crt: '1', descricao: 'Simples Nacional' },
  { codigo: 'SIMPLES_EXCESSO', crt: '2', descricao: 'Simples Nacional, acima do sublimite' },
  { codigo: 'PRESUMIDO', crt: '3', descricao: 'Lucro Presumido' },
  { codigo: 'REAL', crt: '3', descricao: 'Lucro Real' },
];
export const ehSimples = (regime?: string | null) => regime === 'SIMPLES' || regime === 'SIMPLES_EXCESSO' || regime === 'MEI';

export const ORIGENS: Opcao[] = [
  { codigo: '0', descricao: 'Nacional' },
  { codigo: '1', descricao: 'Estrangeira, importação direta' },
  { codigo: '2', descricao: 'Estrangeira, comprada no mercado interno' },
  { codigo: '3', descricao: 'Nacional com mais de 40% de conteúdo importado' },
  { codigo: '4', descricao: 'Nacional, produção conforme processo produtivo básico' },
  { codigo: '5', descricao: 'Nacional com até 40% de conteúdo importado' },
  { codigo: '6', descricao: 'Estrangeira, importação direta, sem similar nacional (lista CAMEX)' },
  { codigo: '7', descricao: 'Estrangeira, mercado interno, sem similar nacional (lista CAMEX)' },
  { codigo: '8', descricao: 'Nacional com mais de 70% de conteúdo importado' },
];

/** Simples Nacional. */
export const CSOSN: Opcao[] = [
  { codigo: '101', descricao: 'Tributada com permissão de crédito' },
  { codigo: '102', descricao: 'Tributada sem permissão de crédito' },
  { codigo: '103', descricao: 'Isenta para a faixa de receita bruta' },
  { codigo: '201', descricao: 'Com crédito e com cobrança de ICMS por substituição tributária' },
  { codigo: '202', descricao: 'Sem crédito e com cobrança de ICMS por substituição tributária' },
  { codigo: '203', descricao: 'Isenta na faixa e com cobrança de ICMS por substituição tributária' },
  { codigo: '300', descricao: 'Imune' },
  { codigo: '400', descricao: 'Não tributada' },
  { codigo: '500', descricao: 'ICMS já cobrado antes por substituição tributária' },
  { codigo: '900', descricao: 'Outros' },
];

/** Regime normal (Presumido/Real). */
export const CST_ICMS: Opcao[] = [
  { codigo: '00', descricao: 'Tributada integralmente' },
  { codigo: '02', descricao: 'Tributação monofásica (combustíveis)' },
  { codigo: '10', descricao: 'Tributada e com cobrança de ICMS por substituição tributária' },
  { codigo: '15', descricao: 'Monofásica própria e com retenção (combustíveis)' },
  { codigo: '20', descricao: 'Com redução de base de cálculo' },
  { codigo: '30', descricao: 'Isenta ou não tributada, com substituição tributária' },
  { codigo: '40', descricao: 'Isenta' },
  { codigo: '41', descricao: 'Não tributada' },
  { codigo: '50', descricao: 'Suspensão' },
  { codigo: '51', descricao: 'Diferimento' },
  { codigo: '53', descricao: 'Monofásica com recolhimento diferido (combustíveis)' },
  { codigo: '60', descricao: 'ICMS já cobrado antes por substituição tributária' },
  { codigo: '61', descricao: 'Monofásica cobrada anteriormente (combustíveis)' },
  { codigo: '70', descricao: 'Com redução de base e cobrança por substituição tributária' },
  { codigo: '90', descricao: 'Outras' },
];

export const CST_PIS_COFINS: Opcao[] = [
  { codigo: '01', descricao: 'Tributável, alíquota básica' },
  { codigo: '02', descricao: 'Tributável, alíquota diferenciada' },
  { codigo: '03', descricao: 'Tributável por quantidade' },
  { codigo: '04', descricao: 'Monofásica, revenda a alíquota zero' },
  { codigo: '05', descricao: 'Substituição tributária' },
  { codigo: '06', descricao: 'Alíquota zero' },
  { codigo: '07', descricao: 'Isenta' },
  { codigo: '08', descricao: 'Sem incidência' },
  { codigo: '09', descricao: 'Com suspensão' },
  { codigo: '49', descricao: 'Outras operações de saída' },
  { codigo: '99', descricao: 'Outras operações' },
];

export const CST_IPI: Opcao[] = [
  { codigo: '50', descricao: 'Saída tributada' },
  { codigo: '51', descricao: 'Saída tributável com alíquota zero' },
  { codigo: '52', descricao: 'Saída isenta' },
  { codigo: '53', descricao: 'Saída não tributada' },
  { codigo: '54', descricao: 'Saída imune' },
  { codigo: '55', descricao: 'Saída com suspensão' },
  { codigo: '99', descricao: 'Outras saídas' },
];

/**
 * Reforma tributária (IBS/CBS): classificações mais usadas. Os 3 primeiros dígitos
 * são o CST. A lista completa e oficial está no Portal Nacional da NF-e
 * (tabela cClassTrib); qualquer código de 6 dígitos pode ser digitado.
 */
export const CCLASSTRIB_COMUNS: Opcao[] = [
  { codigo: '000001', descricao: 'Tributação integral (regra geral)' },
  { codigo: '200003', descricao: 'Cesta Básica Nacional (Anexo I): redução de 100%' },
  { codigo: '200034', descricao: 'Alimentos do Anexo VII: redução de 60%' },
  { codigo: '200035', descricao: 'Higiene pessoal e limpeza do Anexo VIII: redução de 60%' },
  { codigo: '410004', descricao: 'Exportação (só NF-e)' },
];

export const CST_IBS_CBS: Record<string, string> = {
  '000': 'Tributação integral',
  '200': 'Alíquota reduzida',
  '410': 'Imunidade e não incidência',
  '510': 'Diferimento',
};

export const ALIQUOTAS_TESTE_2026 = { cbs: '0.90', ibsEstadual: '0.10', ibsMunicipal: '0.00' };

type PerfilSugerido = {
  nome: string;
  tipo: 'PRODUTO' | 'SERVICO';
  padrao: boolean;
  cfopEstadual?: string;
  cfopInterestadual?: string;
  icmsCst?: string;
  pisCst?: string;
  pisAliquota?: string;
  cofinsCst?: string;
  cofinsAliquota?: string;
  observacoes?: string;
};

/**
 * Perfis que o ERP cria sozinho, conforme o regime. São um ponto de partida comum
 * e ficam marcados "a conferir" até o contador revisar.
 */
export function perfisSugeridos(regime: string): PerfilSugerido[] {
  const simples = ehSimples(regime);
  const real = regime === 'REAL';
  const pisCofins = simples
    ? { pisCst: '49', pisAliquota: '0', cofinsCst: '49', cofinsAliquota: '0' }
    : real
      ? { pisCst: '01', pisAliquota: '1.65', cofinsCst: '01', cofinsAliquota: '7.6' }
      : { pisCst: '01', pisAliquota: '0.65', cofinsCst: '01', cofinsAliquota: '3' };
  const icms = simples ? '102' : '00';
  return [
    { nome: 'Revenda de mercadoria', tipo: 'PRODUTO', padrao: true, cfopEstadual: '5102', cfopInterestadual: '6102', icmsCst: icms, ...pisCofins },
    { nome: 'Venda de produção própria', tipo: 'PRODUTO', padrao: false, cfopEstadual: '5101', cfopInterestadual: '6101', icmsCst: icms, ...pisCofins },
    {
      nome: 'Mercadoria com ICMS já pago (substituição tributária)',
      tipo: 'PRODUTO',
      padrao: false,
      cfopEstadual: '5405',
      cfopInterestadual: '6404',
      icmsCst: simples ? '500' : '60',
      ...pisCofins,
    },
    { nome: 'Prestação de serviço', tipo: 'SERVICO', padrao: true, ...pisCofins },
  ];
}
