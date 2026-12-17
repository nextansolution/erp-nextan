import { cnpjValido, cpfValido } from '../common/documento';
import { gtinValido } from '../itens/itens.schemas';
import { CAMPOS, TipoMigracao } from './campos';
import type { Tabela } from './leitura';
import { origem, Origem, Pacote, pacoteVazio, RegItem, RegLancamento, RegPessoa } from './registros';
import { chave, data, digitos, dinheiro, juntar, numero, PARECE_EMPRESA, simNao, texto, uf } from './valores';

/** Valores de uma linha por campo do ERP (já pelo mapeamento das colunas). */
export type Valores = Record<string, string | undefined>;

/**
 * Mapeamento automático pelos títulos das colunas (sem IA): procura o título igual a um
 * dos nomes conhecidos do campo; depois, o título que contém o nome. Cada campo uma vez só.
 */
export function mapearPorTitulos(tipo: TipoMigracao, cabecalho: string[]): (string | null)[] {
  const campos = CAMPOS[tipo];
  const mapa: (string | null)[] = cabecalho.map(() => null);
  const usados = new Set<string>();
  const titulos = cabecalho.map(chave);
  // 1º: título exatamente igual; 2º: título que começa com o nome ("CNPJ/CPF do cliente"); 3º: contém.
  const regras: ((t: string, n: string) => boolean)[] = [(t, n) => t === chave(n), (t, n) => t.startsWith(chave(n) + ' '), (t, n) => chave(n).length > 3 && ` ${t} `.includes(` ${chave(n)} `)];
  for (const regra of regras)
    for (const c of campos) {
      if (usados.has(c.id)) continue;
      const i = titulos.findIndex((t, k) => mapa[k] === null && t && c.nomes.some((n) => regra(t, n)));
      if (i >= 0) {
        mapa[i] = c.id;
        usados.add(c.id);
      }
    }
  return mapa;
}

/** Confere o mapeamento: campo que não existe vira null e campo repetido vale só na primeira coluna. */
export function limparMapeamento(tipo: TipoMigracao, mapa: (string | null | undefined)[], colunas: number): (string | null)[] {
  const validos = new Set(CAMPOS[tipo].map((c) => c.id));
  const usados = new Set<string>();
  return Array.from({ length: colunas }, (_, i) => {
    const c = mapa[i];
    if (!c || !validos.has(c) || usados.has(c)) return null;
    usados.add(c);
    return c;
  });
}

export const camposFaltando = (tipo: TipoMigracao, mapa: (string | null)[]) => CAMPOS[tipo].filter((c) => c.obrigatorio && !mapa.includes(c.id)).map((c) => c.rotulo);

const email = (v: string | undefined, o: Origem, rotulo = 'E-mail') => {
  const lista = String(v ?? '')
    .split(/[;,\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const bons = lista.filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  if (bons.length < lista.length) o.avisos.push(`${rotulo} inválido ignorado: ${lista.filter((e) => !bons.includes(e)).join(', ')}`);
  return bons;
};

const fone = (v: string | undefined) => {
  let d = digitos(v);
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  if (d.length > 11 && d.startsWith('0')) d = d.replace(/^0+/, '');
  return d.length >= 8 ? d.slice(0, 13) : null;
};

/** Converte os valores de uma linha num cadastro de cliente/fornecedor. */
export function converterPessoa(v: Valores, o: Origem, padrao: { ehCliente: boolean; ehFornecedor: boolean } = { ehCliente: true, ehFornecedor: false }): RegPessoa {
  const nome = texto(v.nome, 200) ?? texto(v.nomeFantasia, 200);
  if (!nome || nome.length < 2) o.erros.push('Sem nome');

  let documento: string | null = digitos(v.documento) || null;
  const tipoTexto = chave(v.tipoPessoa);
  let tipoPessoa: 'PF' | 'PJ' | null = /^(pj|j|juridica|pessoa juridica|empresa)$/.test(tipoTexto) ? 'PJ' : /^(pf|f|fisica|pessoa fisica)$/.test(tipoTexto) ? 'PF' : null;
  if (documento) {
    // Planilha que perdeu os zeros à esquerda (Excel trata CPF/CNPJ como número).
    if (documento.length < 11 && tipoPessoa !== 'PJ') documento = documento.padStart(11, '0');
    else if (documento.length > 11 && documento.length < 14) documento = documento.padStart(14, '0');
    const pj = documento.length === 14;
    if (pj ? !cnpjValido(documento) : documento.length !== 11 || !cpfValido(documento)) {
      o.avisos.push(`${pj ? 'CNPJ' : 'CPF'} inválido (${v.documento}): cadastrado sem documento`);
      documento = null;
    } else tipoPessoa = pj ? 'PJ' : 'PF';
  }
  if (!tipoPessoa) tipoPessoa = PARECE_EMPRESA.test(chave(nome)) ? 'PJ' : 'PF';
  if (!documento && tipoPessoa === 'PJ') o.avisos.push('Sem CNPJ: preencha antes de emitir boleto ou nota');

  const papel = chave(v.papel);
  let ehCliente = padrao.ehCliente;
  let ehFornecedor = padrao.ehFornecedor;
  if (papel) {
    const amb = /ambos|cliente e fornecedor|cliente fornecedor/.test(papel);
    ehCliente = amb || /cliente/.test(papel) || (!/fornecedor/.test(papel) && ehCliente);
    ehFornecedor = amb || /fornecedor/.test(papel);
    if (!ehCliente && !ehFornecedor) ehCliente = true;
  }

  const emails = email(v.email, o);
  const cobranca = email(v.emailCobranca, o, 'E-mail de cobrança');
  const cep = digitos(v.cep);
  const situacao = chave(v.situacao);
  return {
    ...o,
    nome: nome ?? '',
    nomeFantasia: texto(v.nomeFantasia, 200) === nome ? null : texto(v.nomeFantasia, 200),
    documento,
    tipoPessoa,
    ehCliente,
    ehFornecedor,
    email: emails[0]?.slice(0, 200) ?? null,
    emailCobranca: (cobranca.length ? cobranca : emails.slice(1)).join(';').slice(0, 200) || null,
    telefone: fone(v.telefone),
    whatsapp: fone(v.whatsapp),
    inscricaoEstadual: /^(isento|isenta)$/i.test(String(v.inscricaoEstadual ?? '').trim()) ? 'ISENTO' : texto(digitos(v.inscricaoEstadual) || null, 20),
    inscricaoMunicipal: texto(digitos(v.inscricaoMunicipal) || null, 20),
    cep: cep.length === 8 ? cep : null,
    logradouro: texto(v.logradouro, 200),
    numero: texto(v.numero, 20),
    complemento: texto(v.complemento, 100),
    bairro: texto(v.bairro, 100),
    cidade: texto(v.cidade, 100),
    uf: uf(v.uf),
    codigoIbge: digitos(v.codigoIbge).length === 7 ? digitos(v.codigoIbge) : null,
    situacao: /inativ|bloque|exclu/.test(situacao) || simNao(v.situacao) === false ? 'INATIVO' : 'ATIVO',
    observacoes: texto(v.observacoes, 5000),
  };
}

/** Converte os valores de uma linha num produto/serviço. */
export function converterItem(v: Valores, o: Origem, tipoPadrao: 'PRODUTO' | 'SERVICO' = 'PRODUTO'): RegItem {
  const descricao = texto(v.descricao, 200);
  if (!descricao || descricao.length < 2) o.erros.push('Sem descrição');
  const t = chave(v.tipo);
  const tipo = /serv/.test(t) ? 'SERVICO' : /prod|merc|mat/.test(t) ? 'PRODUTO' : tipoPadrao;
  const preco = numero(v.preco);
  if (v.preco && preco === null) o.avisos.push(`Preço "${v.preco}" não entendido: ficou 0`);
  if (preco !== null && preco < 0) o.erros.push('Preço negativo');
  const ncm = digitos(v.ncm);
  if (ncm && ncm.length !== 8) o.avisos.push(`NCM "${v.ncm}" não tem 8 dígitos: ignorado`);
  const gtin = digitos(v.gtin);
  const gtinOk = /^(\d{8}|\d{12,14})$/.test(gtin) && gtinValido(gtin);
  if (gtin && !gtinOk && !/^0+$/.test(gtin)) o.avisos.push(`Código de barras "${v.gtin}" inválido: ignorado`);
  const cest = digitos(v.cest);
  return {
    ...o,
    codigo: texto(v.codigo, 40),
    descricao: descricao ?? '',
    tipo,
    unidade: (texto(v.unidade, 10) ?? 'UN').toUpperCase(),
    preco: dinheiro(Math.max(0, preco ?? 0)),
    ncm: ncm.length === 8 ? ncm : null,
    gtin: gtinOk ? gtin : null,
    cest: cest.length === 7 ? cest : null,
    codigoServico: tipo === 'SERVICO' ? texto(v.codigoServico, 10) : null,
    ativo: !(/inativ|bloque|exclu/.test(chave(v.situacao)) || simNao(v.situacao) === false),
    observacoes: texto(v.observacoes, 5000),
  };
}

/** Situação do lançamento pelo texto do sistema antigo. */
export function situacaoLancamento(v: string | undefined, temPagamento: boolean): 'ABERTO' | 'PAGO' | 'CANCELADO' {
  const t = chave(v);
  if (/cancel|estorn|exclu/.test(t)) return 'CANCELADO';
  if (/^(pago|paga|quitad|recebid|liquidad|baixad|conciliad)/.test(t) || simNao(v) === true) return 'PAGO';
  if (t) return 'ABERTO';
  return temPagamento ? 'PAGO' : 'ABERTO';
}

/** Converte os valores de uma linha numa conta a receber/pagar. */
export function converterLancamento(v: Valores, o: Origem, tipo: 'RECEBER' | 'PAGAR'): RegLancamento {
  const nome = texto(v.pessoaNome, 200);
  if (!nome) o.erros.push(tipo === 'RECEBER' ? 'Sem cliente' : 'Sem fornecedor');
  const valor = numero(v.valor);
  if (valor === null) o.erros.push(v.valor ? `Valor "${v.valor}" não entendido` : 'Sem valor');
  else if (valor <= 0) o.erros.push('Valor zerado ou negativo');
  const vencimento = data(v.vencimento);
  if (!vencimento) o.erros.push(v.vencimento ? `Vencimento "${v.vencimento}" não é uma data` : 'Sem vencimento');
  const pagoEm = data(v.pagoEm);
  if (pagoEm === undefined) o.avisos.push(`Data de pagamento "${v.pagoEm}" não entendida`);
  const valorPago = numero(v.valorPago);
  const status = situacaoLancamento(v.situacao, !!pagoEm || (valorPago ?? 0) > 0);
  return {
    ...o,
    tipo,
    pessoa: { nome: nome ?? '', documento: digitos(v.pessoaDocumento) || null },
    descricao: texto(v.descricao, 300) ?? 'Importado do sistema anterior',
    valor: dinheiro(valor ?? 0),
    vencimento: vencimento ?? '',
    status,
    valorPago: status === 'PAGO' ? dinheiro(valorPago && valorPago > 0 ? valorPago : (valor ?? 0)) : null,
    pagoEm: status === 'PAGO' ? (pagoEm ?? vencimento ?? null) : null,
    categoria: texto(v.categoria, 80),
    documento: texto(v.documento, 60),
    codigoBarras: digitos(v.codigoBarras).slice(0, 60) || null,
    observacoes: texto(v.observacoes, 2000),
    contaNome: texto(v.contaNome, 100),
    vinculo: null,
  };
}

/** Linha da planilha → valores por campo, pelo mapeamento. */
export function valoresDaLinha(linha: string[], mapa: (string | null)[]): Valores {
  const v: Valores = {};
  mapa.forEach((campo, i) => {
    if (campo && linha[i] !== undefined && linha[i] !== '') v[campo] = linha[i];
  });
  return v;
}

/** Planilha de qualquer sistema → registros do ERP. */
export function converterPlanilha(tipo: TipoMigracao, t: Tabela, mapa: (string | null)[], opcoes: { tipoItem?: 'PRODUTO' | 'SERVICO' } = {}): Pacote {
  const p = pacoteVazio();
  t.linhas.forEach((linha, i) => {
    const v = valoresDaLinha(linha, mapa);
    const o = origem(t.nome, i + 2);
    if (tipo === 'PESSOAS') p.pessoas.push(converterPessoa(v, o));
    else if (tipo === 'ITENS') p.itens.push(converterItem(v, o, opcoes.tipoItem));
    else p.lancamentos.push(converterLancamento(v, o, tipo));
  });
  return p;
}

export { juntar };
