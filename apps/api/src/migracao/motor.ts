import { randomBytes, randomUUID } from 'node:crypto';
import { and, eq, inArray, ne, notExists, sql } from 'drizzle-orm';
import type { AuditoriaService } from '../auditoria/auditoria.service';
import type { Tx } from '../db/db.service';
import {
  cobrancas,
  contasBancarias,
  contratoItens,
  contratos,
  importacoes,
  itens,
  lancamentos,
  ordensServico,
  osItens,
  pedidoItens,
  pedidos,
  pessoas,
  VinculoImportacao,
} from '../db/schema';
import type { Origem, Pacote, RefPessoa, RegConta, RegContrato, RegItem, RegLancamento, RegLinhaItem, RegOs, RegPedido, RegPessoa } from './registros';
import { chave, PARECE_EMPRESA } from './valores';
import { origem } from './registros';

/**
 * Motor do migrador: confere o pacote contra o que já existe na empresa (prévia) e grava
 * (importar), sempre na mesma ordem: contas, cadastros, produtos, contratos, OS, pedidos, financeiro.
 * Nada é sobrescrito: o que já existe é pulado (ou só tem os campos vazios completados, se pedido).
 */

/** FORA = desmarcada pelo usuário na prévia. */
export type Acao = 'NOVO' | 'EXISTE' | 'COMPLETAR' | 'ERRO' | 'FORA';
export interface LinhaPrevia {
  /** Identifica a linha para desmarcar/remarcar ("etapa|arquivo|linha"). */
  chave: string;
  ref: string;
  titulo: string;
  acao: Acao;
  mensagens: string[];
}
export interface EtapaPrevia {
  id: string;
  nome: string;
  novos: number;
  existentes: number;
  completar: number;
  erros: number;
  avisos: number;
  fora: number;
  /** Etapa deixada para depois (importar por partes). */
  depois: boolean;
  linhas: LinhaPrevia[];
}
export interface Previa {
  etapas: EtapaPrevia[];
  ignorados: { arquivo: string; motivo: string }[];
}

export interface OpcoesImportacao {
  /** Cadastros que já existem: preencher só os campos vazios com o que veio do arquivo. */
  completar?: boolean;
  /** Linhas desmarcadas na prévia ("etapa|arquivo|linha"). */
  excluidos?: string[];
}

/** Chave de uma linha na prévia: etapa + arquivo + linha do arquivo. */
export const chaveLinha = (etapa: string, o: Pick<Origem, 'arquivo' | 'linha'>) => `${etapa}|${o.arquivo}|${o.linha}`;
/** Chave de uma etapa inteira deixada para depois. */
export const chaveEtapa = (etapa: string) => `etapa:${etapa}`;
const DEPOIS = 'Etapa deixada para depois';
/** Produtos e serviços aparecem em etapas separadas na prévia e na planilha. */
const etapaItem = (r: RegItem) => (r.tipo === 'SERVICO' ? 'servicos' : 'produtos');
const etapaLanc = (r: RegLancamento) => (r.tipo === 'RECEBER' ? 'receber' : 'pagar');
const DESMARCADA = 'Desmarcada por você: não entra';

type Autor = { id: string | null; empresaId: string };

interface Passo<R> {
  reg: R;
  acao: Acao;
  /** Id do registro no ERP: novo (gerado aqui) ou o que já existia. */
  id: string | null;
  mensagens: string[];
}

const ETAPAS = [
  ['contas', 'Contas bancárias'],
  ['pessoas', 'Clientes e fornecedores'],
  ['produtos', 'Produtos'],
  ['servicos', 'Serviços'],
  ['contratos', 'Contratos'],
  ['os', 'Ordens de serviço'],
  ['pedidos', 'Pedidos e orçamentos'],
  ['receber', 'Contas a receber'],
  ['pagar', 'Contas a pagar'],
] as const;

const ref = (o: Origem) => `${o.arquivo.split('/').pop()}, linha ${o.linha}`;
const moeda = (v: string) => `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dataBr = (d: string) => d.split('-').reverse().join('/');

/** Palavras de banco que identificam a mesma conta com nomes diferentes ("BANCO CORA" = "Cora"). */
const BANCOS = ['cora', 'c6', 'stone', 'itau', 'bradesco', 'santander', 'caixa', 'brasil', 'inter', 'nubank', 'sicoob', 'sicredi', 'mercado pago', 'pagbank', 'pagseguro', 'asaas', 'btg', 'safra', 'banrisul', 'original', 'caixinha'];
const palavraBanco = (n: string) => BANCOS.find((b) => ` ${chave(n)} `.includes(` ${b} `));

const CAMPOS_COMPLETAR_PESSOA = ['nomeFantasia', 'documento', 'email', 'emailCobranca', 'telefone', 'whatsapp', 'inscricaoEstadual', 'inscricaoMunicipal', 'cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'codigoIbge', 'observacoes'] as const;
const CAMPOS_COMPLETAR_ITEM = ['ncm', 'gtin', 'cest', 'codigoServico', 'observacoes'] as const;
const ROTULOS: Record<string, string> = {
  nomeFantasia: 'fantasia', documento: 'CPF/CNPJ', email: 'e-mail', emailCobranca: 'e-mail de cobrança', telefone: 'telefone', whatsapp: 'celular',
  inscricaoEstadual: 'IE', inscricaoMunicipal: 'IM', cep: 'CEP', logradouro: 'endereço', numero: 'número', complemento: 'complemento', bairro: 'bairro',
  cidade: 'cidade', uf: 'UF', situacao: 'reativa o cadastro', ativo: 'reativa o cadastro', codigoIbge: 'código IBGE', observacoes: 'observações', ncm: 'NCM', gtin: 'código de barras', cest: 'CEST', codigoServico: 'código do serviço',
};

export class Plano {
  contas: Passo<RegConta>[] = [];
  pessoas: Passo<RegPessoa>[] = [];
  itens: Passo<RegItem>[] = [];
  contratos: (Passo<RegContrato> & { clienteId: string | null; numero: number; itens: (RegLinhaItem & { itemId: string | null })[] })[] = [];
  os: (Passo<RegOs> & { clienteId: string | null; numero: number; itens: (RegLinhaItem & { itemId: string | null })[] })[] = [];
  pedidos: (Passo<RegPedido> & { clienteId: string | null; numero: number; itens: (RegLinhaItem & { itemId: string | null })[] })[] = [];
  lancamentos: (Passo<RegLancamento> & { pessoaId: string | null; contaId: string | null; origemId: string | null })[] = [];
  /** Cadastros que já existiam e precisam ser marcados também como cliente ou fornecedor. */
  papeis = new Map<string, { ehCliente?: boolean; ehFornecedor?: boolean; nome: string }>();
  /** Campos a completar em cadastros que já existiam. */
  completar = new Map<string, { entidade: 'pessoa' | 'item'; campos: Record<string, unknown> }>();
  ignorados: Pacote['ignorados'] = [];
  etapasDepois = new Set<string>();
}

/** Monta o plano (sem gravar nada). Usado na prévia e, de novo, dentro da transação de importar. */
export async function planejar(tx: Tx, pacote: Pacote, opcoes: OpcoesImportacao = {}): Promise<Plano> {
  const plano = new Plano();
  plano.ignorados = pacote.ignorados;
  for (const k of opcoes.excluidos ?? []) if (k.startsWith('etapa:')) plano.etapasDepois.add(k.slice(6));
  const excluidos = new Set(opcoes.excluidos ?? []);
  /** Etapa deixada para depois (importar por partes). */
  const etapaFora = (etapa: string) => excluidos.has(chaveEtapa(etapa));
  const linhaFora = (etapa: string, o: Origem) => excluidos.has(chaveLinha(etapa, o));
  const fora = (etapa: string, o: Origem) => etapaFora(etapa) || linhaFora(etapa, o);
  const msgFora = (etapa: string) => (etapaFora(etapa) ? [DEPOIS] : [DESMARCADA]);
  /** Clientes/fornecedores desmarcados: os documentos deles também ficam de fora (não recria pelo nome). */
  const bloqueados = new Set<string>();

  // O que já foi importado antes (para não duplicar se o mesmo backup for enviado de novo).
  const anteriores = new Map<string, string>();
  for (const imp of await tx.select({ criados: importacoes.criados }).from(importacoes).where(eq(importacoes.status, 'IMPORTADA')))
    for (const v of imp.criados) if (v.k) anteriores.set(v.k, v.id);
  /** Chave de origem → id no ERP (anteriores + desta importação). */
  const porChave = new Map(anteriores);

  // ---- Contas bancárias
  const contasDb = await tx.select({ id: contasBancarias.id, nome: contasBancarias.nome }).from(contasBancarias).where(eq(contasBancarias.ativo, true));
  const contaPorNome = new Map<string, string>();
  const acharConta = (nome: string) => {
    const k = chave(nome);
    if (contaPorNome.has(k)) return contaPorNome.get(k)!;
    const exata = contasDb.find((c) => chave(c.nome) === k);
    const palavra = palavraBanco(nome);
    const parecida = palavra ? contasDb.filter((c) => palavraBanco(c.nome) === palavra) : [];
    return exata?.id ?? (parecida.length === 1 ? parecida[0].id : null);
  };
  for (const reg of pacote.contas) {
    if (fora('contas', reg)) {
      plano.contas.push({ reg, acao: 'FORA', id: null, mensagens: msgFora('contas') });
      continue;
    }
    const ant = reg.chave ? anteriores.get(reg.chave) : undefined;
    const existente = ant ?? acharConta(reg.nome);
    const p: Passo<RegConta> = existente
      ? { reg, acao: 'EXISTE', id: existente, mensagens: [ant ? 'Já importada antes' : `Ligada à conta "${contasDb.find((c) => c.id === existente)?.nome ?? reg.nome}" do ERP`] }
      : { reg, acao: 'NOVO', id: randomUUID(), mensagens: ['Entra como conta manual (sem API); ligue a API do banco depois em Contas bancárias'] };
    contaPorNome.set(chave(reg.nome), p.id!);
    if (reg.chave) porChave.set(reg.chave, p.id!);
    plano.contas.push(p);
  }

  // ---- Clientes e fornecedores
  const pessoasDb = await tx.select().from(pessoas);
  const porDoc = new Map<string, { id: string; reg?: RegPessoa }>();
  const porNome = new Map<string, { id: string; reg?: RegPessoa }>();
  const porFantasia = new Map<string, { id: string; reg?: RegPessoa }>();
  for (const p of pessoasDb) {
    if (p.documento) porDoc.set(p.documento, { id: p.id });
    if (!porNome.has(chave(p.nome))) porNome.set(chave(p.nome), { id: p.id });
    if (p.nomeFantasia && !porFantasia.has(chave(p.nomeFantasia))) porFantasia.set(chave(p.nomeFantasia), { id: p.id });
  }
  const indexar = (reg: RegPessoa, id: string) => {
    if (reg.documento && !porDoc.has(reg.documento)) porDoc.set(reg.documento, { id, reg });
    if (!porNome.has(chave(reg.nome))) porNome.set(chave(reg.nome), { id, reg });
    if (reg.nomeFantasia && !porFantasia.has(chave(reg.nomeFantasia))) porFantasia.set(chave(reg.nomeFantasia), { id, reg });
  };
  /** Marca o papel (cliente/fornecedor) num cadastro do plano ou do ERP. */
  const garantirPapel = (alvo: { id: string; reg?: RegPessoa }, papel: 'cliente' | 'fornecedor') => {
    const campo = papel === 'cliente' ? 'ehCliente' : 'ehFornecedor';
    if (alvo.reg) {
      alvo.reg[campo] = true;
      return;
    }
    const db = pessoasDb.find((p) => p.id === alvo.id);
    if (db && !db[campo]) plano.papeis.set(alvo.id, { ...plano.papeis.get(alvo.id), [campo]: true, nome: db.nome });
  };

  for (const reg of pacote.pessoas) {
    const msgs = [...reg.erros, ...reg.avisos];
    if (linhaFora('pessoas', reg)) {
      bloqueados.add(chave(reg.nome));
      if (reg.nomeFantasia) bloqueados.add(chave(reg.nomeFantasia));
      if (reg.documento) bloqueados.add(reg.documento);
      plano.pessoas.push({ reg, acao: 'FORA', id: null, mensagens: [DESMARCADA, 'Contas, OS e contratos dele também ficam de fora'] });
      continue;
    }
    if (reg.erros.length) {
      plano.pessoas.push({ reg, acao: 'ERRO', id: null, mensagens: msgs });
      continue;
    }
    const ant = reg.chave ? anteriores.get(reg.chave) : undefined;
    const achado = ant ? { id: ant } : reg.documento ? porDoc.get(reg.documento) : (porNome.get(chave(reg.nome)) ?? (reg.nomeFantasia ? porFantasia.get(chave(reg.nomeFantasia)) : undefined));
    if (achado) {
      if (reg.chave) porChave.set(reg.chave, achado.id);
      if (reg.ehCliente) garantirPapel(achado, 'cliente');
      if (reg.ehFornecedor) garantirPapel(achado, 'fornecedor');
      if (achado.reg) {
        plano.pessoas.push({ reg, acao: 'EXISTE', id: achado.id, mensagens: ['Repetido no arquivo: juntado com a linha anterior'] });
        continue;
      }
      const db = pessoasDb.find((p) => p.id === achado.id);
      const campos: Record<string, unknown> = {};
      if (opcoes.completar && db) for (const c of CAMPOS_COMPLETAR_PESSOA) if (!db[c] && reg[c] && !(c === 'documento' && porDoc.has(reg[c]!))) campos[c] = reg[c];
      // Cadastro inativo (por exemplo, de uma importação desfeita) que volta no arquivo como ativo: reativa.
      if (db && db.situacao === 'INATIVO' && reg.situacao === 'ATIVO') campos.situacao = 'ATIVO';
      if (Object.keys(campos).length) {
        plano.completar.set(achado.id, { entidade: 'pessoa', campos });
        plano.pessoas.push({ reg, acao: 'COMPLETAR', id: achado.id, mensagens: [`Já existe "${db?.nome}". Preenche: ${Object.keys(campos).map((c) => ROTULOS[c]).join(', ')}`] });
      } else plano.pessoas.push({ reg, acao: 'EXISTE', id: achado.id, mensagens: [ant ? 'Já importado antes' : `Já existe no ERP${db ? `: ${db.nome}` : ''}`] });
      continue;
    }
    if (etapaFora('pessoas')) {
      plano.pessoas.push({ reg, acao: 'FORA', id: null, mensagens: [DEPOIS] });
      continue;
    }
    const id = randomUUID();
    indexar(reg, id);
    if (reg.chave) porChave.set(reg.chave, id);
    plano.pessoas.push({ reg, acao: 'NOVO', id, mensagens: msgs });
  }

  /** Acha o cliente/fornecedor de um documento; se não existir, cadastra (só com o nome). */
  const pessoaPara = (r: RefPessoa, papel: 'cliente' | 'fornecedor', de: Origem): { id: string | null; msg?: string } => {
    const nome = r.nome?.trim();
    if (!nome && !r.documento) return { id: null };
    const achado = (r.documento && porDoc.get(r.documento)) || porNome.get(chave(nome)) || porFantasia.get(chave(nome));
    if (achado) {
      garantirPapel(achado, papel);
      return { id: achado.id };
    }
    const quem = papel === 'cliente' ? 'Cliente' : 'Fornecedor';
    if (bloqueados.has(chave(nome)) || (r.documento && bloqueados.has(r.documento))) return { id: null, msg: `${quem} "${nome}" foi desmarcado: fica de fora` };
    if (etapaFora('pessoas')) return { id: null, msg: `${quem} "${nome}" ainda não está no ERP: importe primeiro a etapa Clientes e fornecedores` };
    const reg: RegPessoa = {
      ...origem(de.arquivo, de.linha),
      nome: nome.slice(0, 200),
      nomeFantasia: null,
      documento: r.documento && (r.documento.length === 11 || r.documento.length === 14) ? r.documento : null,
      tipoPessoa: r.documento?.length === 14 || PARECE_EMPRESA.test(chave(nome)) ? 'PJ' : 'PF',
      ehCliente: papel === 'cliente',
      ehFornecedor: papel === 'fornecedor',
      email: null, emailCobranca: null, telefone: null, whatsapp: null, inscricaoEstadual: null, inscricaoMunicipal: null,
      cep: null, logradouro: null, numero: null, complemento: null, bairro: null, cidade: null, uf: null, codigoIbge: null,
      situacao: 'ATIVO',
      observacoes: 'Cadastrado pelo migrador: aparecia no financeiro/documentos, mas não no cadastro.',
    };
    if (fora('pessoas', reg)) {
      bloqueados.add(chave(nome));
      plano.pessoas.push({ reg, acao: 'FORA', id: null, mensagens: [DESMARCADA, `Não estava no cadastro (aparece em ${ref(de)}); o que for dele fica de fora`] });
      return { id: null, msg: `${quem} "${nome}" foi desmarcado: fica de fora` };
    }
    const id = randomUUID();
    indexar(reg, id);
    plano.pessoas.push({ reg, acao: 'NOVO', id, mensagens: [`Não estava no cadastro: criado só com o nome (aparece em ${ref(de)})`] });
    return { id, msg: `${papel === 'cliente' ? 'Cliente' : 'Fornecedor'} "${nome}" não estava no cadastro: será criado` };
  };

  // ---- Produtos e serviços
  const itensDb = await tx.select().from(itens);
  const itemPorCodigo = new Map<string, string>(itensDb.map((i) => [chave(i.codigo), i.id]));
  const itemPorDesc = new Map<string, string>();
  for (const i of itensDb) if (!itemPorDesc.has(chave(i.descricao))) itemPorDesc.set(chave(i.descricao), i.id);
  let proximoCodigo = Math.max(0, ...itensDb.map((i) => (/^\d{1,9}$/.test(i.codigo) ? Number(i.codigo) : 0)), ...pacote.itens.map((i) => (i.codigo && /^\d{1,9}$/.test(i.codigo) ? Number(i.codigo) : 0))) + 1;
  for (const reg of pacote.itens) {
    if (fora(etapaItem(reg), reg)) {
      plano.itens.push({ reg, acao: 'FORA', id: null, mensagens: msgFora(etapaItem(reg)) });
      continue;
    }
    if (reg.erros.length) {
      plano.itens.push({ reg, acao: 'ERRO', id: null, mensagens: [...reg.erros, ...reg.avisos] });
      continue;
    }
    const ant = reg.chave ? anteriores.get(reg.chave) : undefined;
    const achado = ant ?? (reg.codigo ? itemPorCodigo.get(chave(reg.codigo)) : itemPorDesc.get(chave(reg.descricao)));
    if (achado) {
      const db = itensDb.find((i) => i.id === achado);
      const campos: Record<string, unknown> = {};
      if (opcoes.completar && db) for (const c of CAMPOS_COMPLETAR_ITEM) if (!db[c] && reg[c]) campos[c] = reg[c];
      if (db && !db.ativo && reg.ativo) campos.ativo = true;
      if (Object.keys(campos).length) {
        plano.completar.set(achado, { entidade: 'item', campos });
        plano.itens.push({ reg, acao: 'COMPLETAR', id: achado, mensagens: [`Já existe. Preenche: ${Object.keys(campos).map((c) => ROTULOS[c]).join(', ')}`] });
      } else plano.itens.push({ reg, acao: 'EXISTE', id: achado, mensagens: [ant ? 'Já importado antes' : db ? `Já existe no ERP (código ${db.codigo})` : 'Repetido no arquivo'] });
      if (reg.chave) porChave.set(reg.chave, achado);
      continue;
    }
    const id = randomUUID();
    const msgs = [...reg.avisos];
    if (!reg.codigo) {
      reg.codigo = String(proximoCodigo++);
      msgs.push(`Sem código: recebe o código ${reg.codigo}`);
    }
    itemPorCodigo.set(chave(reg.codigo), id);
    if (!itemPorDesc.has(chave(reg.descricao))) itemPorDesc.set(chave(reg.descricao), id);
    if (reg.chave) porChave.set(reg.chave, id);
    plano.itens.push({ reg, acao: 'NOVO', id, mensagens: msgs });
  }
  const ligarItens = (ls: RegLinhaItem[]) => ls.map((l) => ({ ...l, itemId: itemPorDesc.get(chave(l.descricao)) ?? null }));

  /** Número do documento: o mesmo do sistema antigo, se estiver livre; senão o próximo. */
  const numerador = (usadosDb: number[]) => {
    const usados = new Set(usadosDb);
    let prox = Math.max(0, ...usadosDb) + 1;
    const reservar = (n: number | null) => {
      if (n && n > 0 && !usados.has(n)) {
        usados.add(n);
        return n;
      }
      return 0;
    };
    const proximo = () => {
      while (usados.has(prox)) prox++;
      usados.add(prox);
      return prox;
    };
    return { reservar, proximo, atualizar: (n: number) => (prox = Math.max(prox, n + 1)) };
  };

  // Contas do financeiro que pertencem a uma OS/pedido do sistema antigo: a OS/pedido está faturada.
  const faturados = new Set(pacote.lancamentos.filter((l) => l.vinculo && !l.erros.length && !linhaFora(etapaLanc(l), l) && l.status !== 'CANCELADO').map((l) => l.vinculo!.chave));

  // ---- Contratos
  // Todos os números (também de contratos encerrados, como os de uma importação desfeita) estão ocupados;
  // para saber se o contrato já existe, só valem os que não foram encerrados.
  const todosContratos = await tx.select({ id: contratos.id, numero: contratos.numero, clienteId: contratos.clienteId, descricao: contratos.descricao, status: contratos.status }).from(contratos);
  const contratosDb = todosContratos.filter((c) => c.status !== 'ENCERRADO');
  const numContrato = numerador(todosContratos.map((c) => c.numero));
  const pendNumContrato: (typeof plano.contratos)[number][] = [];
  for (const reg of pacote.contratos) {
    if (fora('contratos', reg)) {
      plano.contratos.push({ reg, clienteId: null, numero: 0, itens: ligarItens(reg.itens), acao: 'FORA', id: null, mensagens: msgFora('contratos') });
      continue;
    }
    const msgs = [...reg.erros, ...reg.avisos];
    const cli = reg.erros.length ? { id: null } : pessoaPara(reg.cliente, 'cliente', reg);
    if (cli.msg) msgs.push(cli.msg);
    if (!cli.id && !reg.erros.length) msgs.unshift('Sem cliente');
    const ant = reg.chave ? anteriores.get(reg.chave) : undefined;
    const igual = contratosDb.find((c) => c.clienteId === cli.id && chave(c.descricao) === chave(reg.descricao));
    const base = { reg, clienteId: cli.id, numero: 0, itens: ligarItens(reg.itens) };
    if (reg.erros.length || !cli.id) plano.contratos.push({ ...base, acao: 'ERRO', id: null, mensagens: msgs });
    else if (ant || igual) plano.contratos.push({ ...base, acao: 'EXISTE', id: ant ?? igual!.id, mensagens: [ant ? 'Já importado antes' : `Já existe o contrato ${igual!.numero} deste cliente com a mesma descrição`] });
    else {
      const p = { ...base, acao: 'NOVO' as const, id: randomUUID(), mensagens: msgs, numero: numContrato.reservar(reg.numeroOrigem) };
      if (!p.numero) pendNumContrato.push(p);
      plano.contratos.push(p);
    }
  }
  for (const p of pendNumContrato) {
    p.numero = numContrato.proximo();
    if (p.reg.numeroOrigem) p.mensagens.push(`O número ${p.reg.numeroOrigem} já está em uso no ERP: fica com o ${p.numero}`);
  }

  // ---- Ordens de serviço
  const osDb = await tx.select({ numero: ordensServico.numero }).from(ordensServico);
  const numOs = numerador(osDb.map((o) => o.numero));
  const pendNumOs: (typeof plano.os)[number][] = [];
  for (const reg of pacote.os) {
    if (fora('os', reg)) {
      plano.os.push({ reg, clienteId: null, numero: 0, itens: ligarItens(reg.itens), acao: 'FORA', id: null, mensagens: msgFora('os') });
      continue;
    }
    const msgs = [...reg.erros, ...reg.avisos];
    const cli = reg.erros.length ? { id: null } : pessoaPara(reg.cliente, 'cliente', reg);
    if (cli.msg) msgs.push(cli.msg);
    if (!cli.id && !reg.erros.length) msgs.unshift('Sem cliente');
    const ant = reg.chave ? anteriores.get(reg.chave) : undefined;
    if (reg.chave && faturados.has(reg.chave) && reg.status !== 'FATURADA') {
      reg.status = 'FATURADA';
      msgs.push('Tem conta a receber no arquivo: entra como faturada');
    }
    const base = { reg, clienteId: cli.id, numero: 0, itens: ligarItens(reg.itens) };
    if (reg.erros.length || !cli.id) plano.os.push({ ...base, acao: 'ERRO', id: null, mensagens: msgs });
    else if (ant) plano.os.push({ ...base, acao: 'EXISTE', id: ant, mensagens: ['Já importada antes'] });
    else {
      const p = { ...base, acao: 'NOVO' as const, id: randomUUID(), mensagens: msgs, numero: numOs.reservar(reg.numeroOrigem) };
      if (!p.numero) pendNumOs.push(p);
      if (reg.chave) porChave.set(reg.chave, p.id);
      plano.os.push(p);
    }
  }
  for (const p of pendNumOs) {
    p.numero = numOs.proximo();
    if (p.reg.numeroOrigem) p.mensagens.push(`O número ${p.reg.numeroOrigem} já está em uso no ERP: fica com o ${p.numero}`);
  }

  // ---- Pedidos e orçamentos
  const pedDb = await tx.select({ numero: pedidos.numero }).from(pedidos);
  const numPed = numerador(pedDb.map((o) => o.numero));
  const pendNumPed: (typeof plano.pedidos)[number][] = [];
  for (const reg of pacote.pedidos) {
    if (fora('pedidos', reg)) {
      plano.pedidos.push({ reg, clienteId: null, numero: 0, itens: ligarItens(reg.itens), acao: 'FORA', id: null, mensagens: msgFora('pedidos') });
      continue;
    }
    const msgs = [...reg.erros, ...reg.avisos];
    const cli = reg.erros.length ? { id: null } : pessoaPara(reg.cliente, 'cliente', reg);
    if (cli.msg) msgs.push(cli.msg);
    if (!cli.id && !reg.erros.length) msgs.unshift('Sem cliente');
    const ant = reg.chave ? anteriores.get(reg.chave) : undefined;
    if (reg.chave && faturados.has(reg.chave) && reg.status !== 'FATURADO') {
      reg.status = 'FATURADO';
      msgs.push('Tem conta a receber no arquivo: entra como faturado');
    }
    const base = { reg, clienteId: cli.id, numero: 0, itens: ligarItens(reg.itens) };
    if (reg.erros.length || !cli.id) plano.pedidos.push({ ...base, acao: 'ERRO', id: null, mensagens: msgs });
    else if (ant) plano.pedidos.push({ ...base, acao: 'EXISTE', id: ant, mensagens: ['Já importado antes'] });
    else {
      const p = { ...base, acao: 'NOVO' as const, id: randomUUID(), mensagens: msgs, numero: numPed.reservar(reg.numeroOrigem) };
      if (!p.numero) pendNumPed.push(p);
      if (reg.chave) porChave.set(reg.chave, p.id);
      plano.pedidos.push(p);
    }
  }
  for (const p of pendNumPed) {
    p.numero = numPed.proximo();
    if (p.reg.numeroOrigem) p.mensagens.push(`O número ${p.reg.numeroOrigem} já está em uso no ERP: fica com o ${p.numero}`);
  }

  // ---- Contas a receber e a pagar
  const lancDb = await tx
    .select({ tipo: lancamentos.tipo, pessoaId: lancamentos.pessoaId, vencimento: lancamentos.vencimento, valor: lancamentos.valor, descricao: lancamentos.descricao })
    .from(lancamentos)
    .where(ne(lancamentos.status, 'CANCELADO'));
  const chaveLanc = (tipo: string, pessoaId: string, venc: string, valor: string, desc: string) => `${tipo}|${pessoaId}|${venc}|${Number(valor).toFixed(2)}|${chave(desc)}`;
  const existentes = new Set(lancDb.map((l) => chaveLanc(l.tipo, l.pessoaId, l.vencimento, l.valor, l.descricao)));
  for (const reg of pacote.lancamentos) {
    if (fora(etapaLanc(reg), reg)) {
      plano.lancamentos.push({ reg, pessoaId: null, contaId: null, origemId: null, acao: 'FORA', id: null, mensagens: msgFora(etapaLanc(reg)) });
      continue;
    }
    const msgs = [...reg.erros, ...reg.avisos];
    const papel = reg.tipo === 'RECEBER' ? 'cliente' : 'fornecedor';
    const p = reg.erros.length ? { id: null } : pessoaPara(reg.pessoa, papel, reg);
    if (p.msg) msgs.push(p.msg);
    let contaId: string | null = null;
    if (reg.contaNome) {
      contaId = acharConta(reg.contaNome);
      if (!contaId) msgs.push(`Conta "${reg.contaNome}" não existe no ERP: fica sem conta`);
    }
    let origemId: string | null = null;
    if (reg.vinculo) origemId = porChave.get(reg.vinculo.chave) ?? null;
    const base = { reg, pessoaId: p.id, contaId, origemId };
    if (reg.erros.length || !p.id) {
      plano.lancamentos.push({ ...base, acao: 'ERRO', id: null, mensagens: msgs.length ? msgs : [`Sem ${papel}`] });
      continue;
    }
    const k = chaveLanc(reg.tipo, p.id, reg.vencimento, reg.valor, reg.descricao);
    if (existentes.has(k)) {
      plano.lancamentos.push({ ...base, acao: 'EXISTE', id: null, mensagens: ['Já existe no ERP (mesmo cliente/fornecedor, vencimento, valor e descrição)'] });
      continue;
    }
    plano.lancamentos.push({ ...base, acao: 'NOVO', id: randomUUID(), mensagens: msgs });
  }
  return plano;
}

/** A prévia que a tela mostra: por etapa, quantos entram, quantos já existem e o que tem problema. */
export function previa(plano: Plano, limite = 3000): Previa {
  const titulos: Record<string, (p: any) => string> = {
    contas: (p: Passo<RegConta>) => p.reg.nome,
    pessoas: (p: Passo<RegPessoa>) => `${p.reg.nome}${p.reg.documento ? ` · ${p.reg.documento}` : ''}${p.reg.ehFornecedor ? (p.reg.ehCliente ? ' · cliente e fornecedor' : ' · fornecedor') : ''}`,
    produtos: (p: Passo<RegItem>) => `${p.reg.codigo ? `${p.reg.codigo} · ` : ''}${p.reg.descricao} · ${moeda(p.reg.preco)}`,
    contratos: (p: Plano['contratos'][number]) => `${p.numero ? `Contrato ${p.numero} · ` : ''}${p.reg.cliente.nome} · ${p.reg.descricao} · ${moeda(p.itens.reduce((s, i) => s + Number(i.valorUnitario) * Number(i.quantidade), 0).toFixed(2))}/mês`,
    os: (p: Plano['os'][number]) => `${p.reg.orcamento ? 'Orçamento' : 'OS'} ${p.numero || p.reg.numeroOrigem || ''} · ${p.reg.cliente.nome} · ${p.reg.status.toLowerCase().replace('_', ' ')}`,
    pedidos: (p: Plano['pedidos'][number]) => `Pedido ${p.numero || p.reg.numeroOrigem || ''} · ${p.reg.cliente.nome} · ${p.reg.status.toLowerCase()}`,
    receber: (p: Plano['lancamentos'][number]) => `${p.reg.vencimento ? dataBr(p.reg.vencimento) : '?'} · ${p.reg.pessoa.nome} · ${p.reg.descricao} · ${moeda(p.reg.valor)}${p.reg.status === 'PAGO' ? ' · pago' : p.reg.status === 'CANCELADO' ? ' · cancelado' : ''}`,
  };
  titulos.pagar = titulos.receber;
  titulos.servicos = titulos.produtos;
  const listas: Record<string, Passo<any>[]> = {
    contas: plano.contas,
    pessoas: plano.pessoas,
    produtos: plano.itens.filter((p) => p.reg.tipo !== 'SERVICO'),
    servicos: plano.itens.filter((p) => p.reg.tipo === 'SERVICO'),
    contratos: plano.contratos,
    os: plano.os,
    pedidos: plano.pedidos,
    receber: plano.lancamentos.filter((l) => l.reg.tipo === 'RECEBER'),
    pagar: plano.lancamentos.filter((l) => l.reg.tipo === 'PAGAR'),
  };
  /** "Também passa a ser fornecedor" no cadastro que já existia. */
  const papelExtra = (pid: string | null) => {
    const papel = pid ? plano.papeis.get(pid) : undefined;
    if (!papel) return [];
    return [`Também passa a ser ${[papel.ehCliente && 'cliente', papel.ehFornecedor && 'fornecedor'].filter(Boolean).join(' e ')}`];
  };
  const etapas: EtapaPrevia[] = [];
  for (const [id, nome] of ETAPAS) {
    const lista = listas[id];
    if (!lista.length) continue;
    const conta = (a: Acao) => lista.filter((p) => p.acao === a).length;
    // Problemas primeiro, para a pessoa ver logo o que precisa de atenção.
    const ordem = (p: Passo<any>) => (p.acao === 'ERRO' ? 0 : p.mensagens.length && p.acao === 'NOVO' ? 1 : p.acao === 'NOVO' ? 2 : p.acao === 'FORA' ? 4 : 3);
    const ordenada = [...lista].sort((a, b) => ordem(a) - ordem(b));
    etapas.push({
      id,
      nome,
      novos: conta('NOVO'),
      existentes: conta('EXISTE'),
      completar: conta('COMPLETAR'),
      erros: conta('ERRO'),
      avisos: lista.filter((p) => p.acao === 'NOVO' && p.mensagens.length).length,
      fora: conta('FORA'),
      depois: plano.etapasDepois.has(id),
      linhas: ordenada.slice(0, limite).map((p) => ({ chave: chaveLinha(id, p.reg), ref: ref(p.reg), titulo: titulos[id](p), acao: p.acao, mensagens: [...p.mensagens, ...(id === 'pessoas' && p.acao !== 'NOVO' ? papelExtra(p.id) : [])] })),
    });
  }
  return { etapas, ignorados: plano.ignorados };
}

/** Grava o plano. Tudo na mesma transação: ou entra tudo, ou nada. */
export async function executar(tx: Tx, plano: Plano, autor: Autor, auditoria: AuditoriaService): Promise<VinculoImportacao[]> {
  const criados: VinculoImportacao[] = [];
  const empresaId = autor.empresaId;
  const registrar = async (entidade: string, id: string, k: string | undefined, depois: unknown) => {
    criados.push({ e: entidade, id, ...(k ? { k } : {}) });
    await auditoria.registrar(tx, autor, 'IMPORTAR', entidade, id, null, depois);
  };
  const novos = <T extends { acao: Acao }>(l: T[]) => l.filter((p) => p.acao === 'NOVO');

  for (const p of novos(plano.contas)) {
    const r = p.reg;
    const [c] = await tx
      .insert(contasBancarias)
      .values({ id: p.id!, empresaId, nome: r.nome, provedor: 'MANUAL', agencia: r.agencia, conta: r.conta, webhookToken: randomBytes(24).toString('hex'), ativo: r.ativo, ...(r.multaPercentual ? { multaPercentual: r.multaPercentual } : {}) })
      .returning();
    await registrar('conta_bancaria', c.id, r.chave, c);
  }

  for (const p of novos(plano.pessoas)) {
    const { arquivo, linha, chave: k, avisos, erros, ...dados } = p.reg;
    const [n] = await tx.insert(pessoas).values({ ...dados, id: p.id!, empresaId }).returning();
    await registrar('pessoa', n.id, k, n);
  }
  for (const [id, papel] of plano.papeis) {
    const { nome, ...campos } = papel;
    await tx.update(pessoas).set({ ...campos, atualizadoEm: new Date() }).where(eq(pessoas.id, id));
    await auditoria.registrar(tx, autor, 'ALTERAR', 'pessoa', id, null, { ...campos, motivo: 'importação de dados' });
  }

  for (const p of novos(plano.itens)) {
    const { arquivo, linha, chave: k, avisos, erros, ...dados } = p.reg;
    const [n] = await tx.insert(itens).values({ ...dados, codigo: dados.codigo!, id: p.id!, empresaId }).returning();
    await registrar('item', n.id, k, n);
  }

  for (const [id, c] of plano.completar) {
    const tabela = c.entidade === 'pessoa' ? pessoas : itens;
    const [antes] = await tx.select().from(tabela as any).where(eq((tabela as any).id, id));
    await tx.update(tabela as any).set({ ...c.campos, atualizadoEm: new Date() }).where(eq((tabela as any).id, id));
    await auditoria.registrar(tx, autor, 'ALTERAR', c.entidade, id, antes, { ...c.campos, motivo: 'importação de dados (campos vazios completados)' });
  }

  for (const p of novos(plano.contratos)) {
    const r = p.reg;
    const [c] = await tx
      .insert(contratos)
      .values({ id: p.id!, empresaId, numero: p.numero, clienteId: p.clienteId!, descricao: r.descricao, dataInicio: r.dataInicio, dataFim: r.dataFim, diaVencimento: r.diaVencimento, periodicidade: r.periodicidade, cobrarProporcional: false, status: r.status, observacoes: r.observacoes })
      .returning();
    if (p.itens.length) await tx.insert(contratoItens).values(p.itens.map((i) => ({ empresaId, contratoId: c.id, itemId: i.itemId, descricao: i.descricao, quantidade: i.quantidade, valorUnitario: i.valorUnitario })));
    await registrar('contrato', c.id, r.chave, { ...c, itens: p.itens });
  }

  for (const p of novos(plano.os)) {
    const r = p.reg;
    const fechada = r.status === 'CONCLUIDA' || r.status === 'FATURADA';
    const [o] = await tx
      .insert(ordensServico)
      .values({
        id: p.id!, empresaId, numero: p.numero, clienteId: p.clienteId!, status: r.status, orcamento: r.orcamento, dataAbertura: r.dataAbertura, previsao: r.previsao,
        solicitacao: r.solicitacao, solucao: r.solucao, equipamento: r.equipamento, garantiaDias: r.garantiaDias, desconto: r.desconto, condicaoPagamento: r.condicaoPagamento,
        observacoes: r.observacoes, concluidaEm: fechada ? new Date(`${r.dataAbertura}T12:00:00-03:00`) : null,
      })
      .returning();
    if (p.itens.length) await tx.insert(osItens).values(p.itens.map((i) => ({ empresaId, osId: o.id, itemId: i.itemId, tipo: i.tipo, descricao: i.descricao, quantidade: i.quantidade, valorUnitario: i.valorUnitario })));
    await registrar('os', o.id, r.chave, { ...o, itens: p.itens });
  }

  for (const p of novos(plano.pedidos)) {
    const r = p.reg;
    const [o] = await tx
      .insert(pedidos)
      .values({
        id: p.id!, empresaId, numero: p.numero, clienteId: p.clienteId!, status: r.status, previsaoEntrega: r.previsaoEntrega, desconto: r.desconto, frete: r.frete,
        condicaoPagamento: r.condicaoPagamento, observacoes: r.observacoes, aprovadoEm: r.status === 'APROVADO' || r.status === 'FATURADO' ? new Date(`${r.data ?? new Date().toISOString().slice(0, 10)}T12:00:00-03:00`) : null,
        ...(r.data ? { criadoEm: new Date(`${r.data}T12:00:00-03:00`) } : {}),
      })
      .returning();
    if (p.itens.length) await tx.insert(pedidoItens).values(p.itens.map((i) => ({ empresaId, pedidoId: o.id, itemId: i.itemId, descricao: i.descricao, quantidade: i.quantidade, valorUnitario: i.valorUnitario })));
    await registrar('pedido', o.id, r.chave, { ...o, itens: p.itens });
  }

  for (const p of novos(plano.lancamentos)) {
    const r = p.reg;
    const origemTipo = r.vinculo && p.origemId ? r.vinculo.tipo : 'AVULSO';
    const [l] = await tx
      .insert(lancamentos)
      .values({
        id: p.id!, empresaId, tipo: r.tipo, origem: origemTipo, origemId: origemTipo === 'AVULSO' ? null : p.origemId, pessoaId: p.pessoaId!, descricao: r.descricao, valor: r.valor,
        vencimento: r.vencimento, status: r.status, valorPago: r.valorPago, pagoEm: r.pagoEm, categoria: r.categoria, documento: r.documento, codigoBarras: r.codigoBarras,
        observacoes: r.observacoes, contaBancariaId: p.contaId,
      })
      .returning();
    await registrar('lancamento', l.id, r.chave, l);
  }
  return criados;
}

/** Resumo por etapa, guardado no histórico da importação. */
export function resumir(plano: Plano) {
  const p = previa(plano, 0);
  return Object.fromEntries(p.etapas.map((e) => [e.id, { novos: e.novos, existentes: e.existentes + e.completar, erros: e.erros }]));
}

/**
 * Desfaz uma importação: nada é apagado (regra do ERP). Cadastros e contas bancárias são
 * inativados, contratos encerrados, OS excluídas (lixeira), pedidos e contas canceladas.
 */
export async function desfazer(tx: Tx, criados: VinculoImportacao[], autor: Autor, auditoria: AuditoriaService) {
  const ids = (e: string) => criados.filter((c) => c.e === e).map((c) => c.id);
  let total = 0;
  const marcar = async (entidade: string, id: string, antes: unknown, depois: unknown) => {
    total++;
    await auditoria.registrar(tx, autor, 'DESFAZER_IMPORTACAO', entidade, id, antes, depois);
  };
  for (const id of ids('lancamento')) {
    const [l] = await tx.update(lancamentos).set({ status: 'CANCELADO', atualizadoEm: new Date() }).where(and(eq(lancamentos.id, id), ne(lancamentos.status, 'CANCELADO'))).returning({ id: lancamentos.id });
    if (l) await marcar('lancamento', id, null, { status: 'CANCELADO' });
  }
  for (const id of ids('pedido')) {
    const [l] = await tx.update(pedidos).set({ status: 'CANCELADO', atualizadoEm: new Date() }).where(and(eq(pedidos.id, id), ne(pedidos.status, 'CANCELADO'))).returning({ id: pedidos.id });
    if (l) await marcar('pedido', id, null, { status: 'CANCELADO' });
  }
  for (const id of ids('os')) {
    const [l] = await tx.update(ordensServico).set({ excluidaEm: new Date(), atualizadoEm: new Date() }).where(eq(ordensServico.id, id)).returning({ id: ordensServico.id });
    if (l) await marcar('os', id, null, { excluida: true });
  }
  for (const id of ids('contrato')) {
    // Mensalidades que o ERP já gerou para o contrato importado e ainda estão em aberto saem junto,
    // menos as que já têm boleto emitido no banco (essas se cancelam pela tela, que cancela o boleto).
    const geradas = await tx
      .update(lancamentos)
      .set({ status: 'CANCELADO', atualizadoEm: new Date() })
      .where(
        and(
          eq(lancamentos.contratoId, id),
          eq(lancamentos.status, 'ABERTO'),
          notExists(tx.select({ x: sql`1` }).from(cobrancas).where(and(eq(cobrancas.lancamentoId, lancamentos.id), inArray(cobrancas.status, ['PENDENTE', 'EMITIDA', 'PAGA'])))),
        ),
      )
      .returning({ id: lancamentos.id });
    for (const g of geradas) await marcar('lancamento', g.id, { status: 'ABERTO' }, { status: 'CANCELADO' });
    const [l] = await tx.update(contratos).set({ status: 'ENCERRADO', atualizadoEm: new Date() }).where(eq(contratos.id, id)).returning({ id: contratos.id });
    if (l) await marcar('contrato', id, null, { status: 'ENCERRADO' });
  }
  for (const id of ids('item')) {
    await tx.update(itens).set({ ativo: false, atualizadoEm: new Date() }).where(eq(itens.id, id));
    await marcar('item', id, null, { ativo: false });
  }
  for (const id of ids('pessoa')) {
    await tx.update(pessoas).set({ situacao: 'INATIVO', atualizadoEm: new Date() }).where(eq(pessoas.id, id));
    await marcar('pessoa', id, null, { situacao: 'INATIVO' });
  }
  for (const id of ids('conta_bancaria')) {
    await tx.update(contasBancarias).set({ ativo: false, padrao: false, atualizadoEm: new Date() }).where(eq(contasBancarias.id, id));
    await marcar('conta_bancaria', id, null, { ativo: false });
  }
  return total;
}

const SITUACAO_LINHA: Record<Acao, string> = { NOVO: 'Entra', EXISTE: 'Já existe', COMPLETAR: 'Completa o cadastro', ERRO: 'Erro (fica de fora)', FORA: 'Desmarcada' };
const simNao = (b: boolean) => (b ? 'Sim' : 'Não');
const br = (d: string | null | undefined) => (d ? d.split('-').reverse().join('/') : '');
const num = (v: string | null | undefined) => (v === null || v === undefined || v === '' ? null : Number(v));
const totalItens = (ls: RegLinhaItem[]) => Math.round(ls.reduce((s, i) => s + Number(i.quantidade) * Number(i.valorUnitario), 0) * 100) / 100;
const textoItens = (ls: RegLinhaItem[]) => ls.map((i) => `${Number(i.quantidade)} x ${i.descricao} (${Number(i.valorUnitario).toFixed(2).replace('.', ',')})`).join('; ');

/**
 * A prévia em planilha, para conferir com calma no Excel: uma aba por etapa, todos os campos
 * já convertidos como vão entrar no ERP, e a situação de cada linha.
 */
export function abasConferencia(plano: Plano): { nome: string; linhas: (string | number | null)[][] }[] {
  const comum = ['Situação', 'Observações da importação', 'Arquivo e linha'];
  const base = (p: Passo<any>) => [p.acao === 'FORA' && p.mensagens[0] === DEPOIS ? 'Para depois' : SITUACAO_LINHA[p.acao], p.mensagens.join(' | '), ref(p.reg)];
  const abas: { nome: string; linhas: (string | number | null)[][] }[] = [];
  const aba = <P extends Passo<any>>(nome: string, lista: P[], titulos: string[], campos: (p: P) => (string | number | null)[]) => {
    if (lista.length) abas.push({ nome, linhas: [[...comum, ...titulos], ...lista.map((p) => [...base(p), ...campos(p)])] });
  };
  aba('Contas bancárias', plano.contas, ['Nome', 'Agência', 'Conta', 'Multa %'], (p) => [p.reg.nome, p.reg.agencia, p.reg.conta, num(p.reg.multaPercentual)]);
  aba(
    'Clientes e fornecedores',
    plano.pessoas,
    ['Nome / razão social', 'Fantasia', 'CPF/CNPJ', 'Tipo', 'Cliente', 'Fornecedor', 'E-mail', 'E-mail de cobrança', 'Telefone', 'Celular', 'IE', 'IM', 'CEP', 'Endereço', 'Número', 'Complemento', 'Bairro', 'Cidade', 'UF', 'Situação no cadastro', 'Observações'],
    (p) => {
      const r = p.reg;
      return [r.nome, r.nomeFantasia, r.documento, r.tipoPessoa, simNao(r.ehCliente), simNao(r.ehFornecedor), r.email, r.emailCobranca, r.telefone, r.whatsapp, r.inscricaoEstadual, r.inscricaoMunicipal, r.cep, r.logradouro, r.numero, r.complemento, r.bairro, r.cidade, r.uf, r.situacao === 'ATIVO' ? 'Ativo' : 'Inativo', r.observacoes];
    },
  );
  for (const [nome, tipo] of [['Produtos', 'PRODUTO'], ['Serviços', 'SERVICO']] as const)
  aba(nome, plano.itens.filter((p) => p.reg.tipo === tipo), ['Código', 'Descrição', 'Tipo', 'Unidade', 'Preço', 'NCM', 'Código de barras', 'CEST', 'Código do serviço', 'Ativo', 'Observações'], (p) => {
    const r = p.reg;
    return [r.codigo, r.descricao, r.tipo === 'SERVICO' ? 'Serviço' : 'Produto', r.unidade, num(r.preco), r.ncm, r.gtin, r.cest, r.codigoServico, simNao(r.ativo), r.observacoes];
  });
  aba('Contratos', plano.contratos, ['Número no ERP', 'Cliente', 'Descrição', 'Começa a cobrar em', 'Fim', 'Dia do vencimento', 'Periodicidade', 'Situação do contrato', 'Valor mensal', 'Serviços', 'Observações'], (p) => {
    const r = p.reg;
    return [p.numero || null, r.cliente.nome, r.descricao, br(r.dataInicio), br(r.dataFim), r.diaVencimento, r.periodicidade.toLowerCase(), r.status.toLowerCase(), totalItens(r.itens), textoItens(r.itens), r.observacoes];
  });
  aba('Ordens de serviço', plano.os, ['Número no ERP', 'Número antigo', 'Cliente', 'Orçamento', 'Situação da OS', 'Abertura', 'Solicitação', 'Solução', 'Equipamento', 'Desconto', 'Total dos itens', 'Itens', 'Pagamento', 'Observações'], (p) => {
    const r = p.reg;
    return [p.numero || null, r.numeroOrigem, r.cliente.nome, simNao(r.orcamento), r.status.toLowerCase().replace('_', ' '), br(r.dataAbertura), r.solicitacao, r.solucao, r.equipamento, num(r.desconto), totalItens(r.itens), textoItens(r.itens), r.condicaoPagamento, r.observacoes];
  });
  aba('Pedidos', plano.pedidos, ['Número no ERP', 'Número antigo', 'Cliente', 'Situação do pedido', 'Data', 'Desconto', 'Frete', 'Total dos itens', 'Itens', 'Pagamento', 'Observações'], (p) => {
    const r = p.reg;
    return [p.numero || null, r.numeroOrigem, r.cliente.nome, r.status.toLowerCase(), br(r.data), num(r.desconto), num(r.frete), totalItens(r.itens), textoItens(r.itens), r.condicaoPagamento, r.observacoes];
  });
  for (const [nome, tipo, quem] of [['Contas a receber', 'RECEBER', 'Cliente'], ['Contas a pagar', 'PAGAR', 'Fornecedor']] as const)
    aba(nome, plano.lancamentos.filter((l) => l.reg.tipo === tipo), [quem, 'CPF/CNPJ', 'Descrição', 'Valor', 'Vencimento', 'Situação da conta', 'Valor pago', 'Pago em', 'Categoria', 'Nº documento', 'Conta bancária (antiga)', 'Ligada a', 'Observações'], (p) => {
      const r = p.reg;
      return [r.pessoa.nome, r.pessoa.documento, r.descricao, num(r.valor), br(r.vencimento), r.status === 'PAGO' ? 'Pago' : r.status === 'CANCELADO' ? 'Cancelado' : 'Em aberto', num(r.valorPago), br(r.pagoEm), r.categoria, r.documento, r.contaNome, r.vinculo ? `${r.vinculo.tipo === 'OS' ? 'OS' : 'Pedido'} ${r.vinculo.chave.split(':').pop()}` : null, r.observacoes];
    });
  return abas;
}
