import { api } from './api';

export type Opcao = { codigo: string; descricao: string };
export type Tabelas = {
  regimes: (Opcao & { crt: string })[];
  origens: Opcao[];
  csosn: Opcao[];
  cstIcms: Opcao[];
  cstPisCofins: Opcao[];
  cstIpi: Opcao[];
  cClassTribComuns: Opcao[];
  cstIbsCbs: Record<string, string>;
  aliquotasTeste2026: { cbs: string; ibsEstadual: string; ibsMunicipal: string };
};
export type PerfilFiscal = {
  id: string;
  nome: string;
  tipo: 'PRODUTO' | 'SERVICO';
  padrao: boolean;
  origem: string;
  cfopEstadual: string | null;
  cfopInterestadual: string | null;
  icmsCst: string | null;
  icmsAliquota: string | null;
  pisCst: string | null;
  pisAliquota: string | null;
  cofinsCst: string | null;
  cofinsAliquota: string | null;
  ipiCst: string | null;
  ipiAliquota: string | null;
  ipiEnquadramento: string | null;
  issAliquota: string | null;
  cClassTrib: string | null;
  ibsCbsCst: string | null;
  conferido: boolean;
  observacoes: string | null;
  ativo: boolean;
};

/** Mesma lista da API (fica aqui para a tela de Dados da empresa abrir sem esperar). */
export const REGIMES = [
  { codigo: 'MEI', descricao: 'MEI' },
  { codigo: 'SIMPLES', descricao: 'Simples Nacional' },
  { codigo: 'SIMPLES_EXCESSO', descricao: 'Simples Nacional, acima do sublimite' },
  { codigo: 'PRESUMIDO', descricao: 'Lucro Presumido' },
  { codigo: 'REAL', descricao: 'Lucro Real' },
];
export const ehSimples = (regime?: string | null) => regime === 'SIMPLES' || regime === 'SIMPLES_EXCESSO' || regime === 'MEI';

let cacheTabelas: Promise<Tabelas> | null = null;
export const tabelasFiscais = () => (cacheTabelas ??= api<Tabelas>('/perfis-fiscais/tabelas'));

export const formatarNcm = (c?: string | null) => (c && c.length === 8 ? `${c.slice(0, 4)}.${c.slice(4, 6)}.${c.slice(6)}` : c ?? '');
const pct = (v?: string | null) => (v == null ? '' : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 4 })}%`);

/** Uma linha que resume a tributação do perfil, em linguagem curta. */
export function resumoPerfil(p: PerfilFiscal, t?: Tabelas | null, regime?: string | null) {
  const partes: string[] = [];
  if (p.tipo === 'PRODUTO') {
    if (p.icmsCst) partes.push(`ICMS ${ehSimples(regime) || p.icmsCst.length === 3 ? 'CSOSN' : 'CST'} ${p.icmsCst}${p.icmsAliquota ? ` (${pct(p.icmsAliquota)})` : ''}`);
    if (p.cfopEstadual || p.cfopInterestadual) partes.push(`CFOP ${[p.cfopEstadual, p.cfopInterestadual].filter(Boolean).join(' / ')}`);
  } else if (p.issAliquota) partes.push(`ISS ${pct(p.issAliquota)}`);
  if (p.pisCst) partes.push(`PIS/COFINS ${p.pisCst}${Number(p.pisAliquota) ? ` (${pct(p.pisAliquota)} / ${pct(p.cofinsAliquota)})` : ''}`);
  if (p.ipiCst) partes.push(`IPI ${p.ipiCst}${Number(p.ipiAliquota) ? ` (${pct(p.ipiAliquota)})` : ''}`);
  if (p.cClassTrib) {
    const comum = t?.cClassTribComuns.find((c) => c.codigo === p.cClassTrib);
    partes.push(`IBS/CBS ${p.cClassTrib}${comum ? ` · ${comum.descricao}` : ''}`);
  }
  return partes.join(' · ');
}
