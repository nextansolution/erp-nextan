import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { cifrar, decifrar } from '../common/cripto';
import { hoje } from '../common/datas';
import { DbService, Tx } from '../db/db.service';
import { EmailService, listaDeEmails, Mensagem } from '../email/email.service';
import { configNfse, contratoItens, contratos, empresas, itens, lancamentos, notasServico, ordensServico, osItens, pedidos, pessoas } from '../db/schema';
import { abrirCertificado, assinarXml, CertificadoA1 } from './certificado';
import { Leiaute, lerNfse, montarCancelamento, montarDps } from './dps';
import { Ambiente, compactar, descompactar, mensagensDeErro, RespostaHttp, TransporteSefin } from './sefin';

type Autor = { id: string | null; empresaId: string };
type Config = typeof configNfse.$inferSelect;
type Nota = typeof notasServico.$inferSelect;
type Origem = { documento: string; recusa?: string; lancamentoId: string | null; contratoId: string | null; osId?: string | null; osDaConta?: string | null; pessoaId: string; valor: string; descricao: string; servico: { codigo: string; nbs: string | null } | null };
export type AjustesOs = { descricao?: string; valor?: string; codigoTributacao?: string | null };

/**
 * Leiaute da DPS em cada ambiente. A produção restrita já pede o leiaute da reforma
 * tributária (NT 009); a produção muda quando o governo marcar a data (ver NFSE_LEIAUTE_PRODUCAO).
 */
export const leiauteDo = (ambiente: Ambiente): Leiaute => (ambiente === 'homologacao' ? 'rtc' : process.env.NFSE_LEIAUTE_PRODUCAO === 'rtc' ? 'rtc' : 'atual');

export interface DadosConfig {
  ambiente?: Ambiente;
  certificado?: { pfx: string; senha: string } | null;
  inscricaoMunicipal?: string | null;
  codigoMunicipio?: string | null;
  cidade?: string | null;
  uf?: string | null;
  opcaoSimples?: '1' | '2' | '3';
  regimeApuracaoSimples?: '1' | '2' | '3' | null;
  regimeEspecial?: string;
  codigoTributacao?: string | null;
  codigoNbs?: string | null;
  aliquotaIss?: string | null;
  percentualTributosSimples?: string | null;
  issRetido?: boolean;
  serie?: string;
}

/** O que a tela recebe: nunca o certificado nem a senha. */
function publica(c: Config | undefined) {
  if (!c) return { configurada: false, certificado: null, pendencias: pendencias(undefined) };
  const { certificadoCifrado, ...resto } = c;
  return {
    ...resto,
    configurada: true,
    certificado: certificadoCifrado ? { titular: c.certificadoTitular, documento: c.certificadoDocumento, validoAte: c.certificadoValidade } : null,
    pendencias: pendencias(c),
  };
}

/** Origem do erro, para o usuário saber se é do governo ou do ERP. */
export const PELO_GOVERNO = 'Recusada pelo governo (Sefin Nacional)';
export const PELO_ERP = 'Barrada pelo ERP';

/** Dica em português para os erros do governo que o próprio usuário resolve na configuração. */
export function comoResolver(erro: string): string {
  if (/E0120/.test(erro)) return `${erro}. Como resolver: apague a inscrição municipal em Fiscal › NFS-e › Configuração e emita de novo.`;
  if (/E0712|E0713/.test(erro)) return `${erro}. Como resolver: confira o regime e os tributos aproximados % em Fiscal › NFS-e › Configuração e emita de novo.`;
  return erro;
}

/** O que falta para conseguir emitir (mostrado na tela, em português). */
export function pendencias(c: Config | undefined): string[] {
  const p: string[] = [];
  if (!c?.certificadoCifrado) p.push('Enviar o certificado digital A1 (.pfx) e a senha');
  else if (c.certificadoValidade && c.certificadoValidade < new Date()) p.push('O certificado digital venceu: envie o novo');
  if (!c?.codigoMunicipio) p.push('Informar o município da empresa');
  if (!c?.codigoTributacao) p.push('Informar o código de tributação nacional do serviço');
  // ME/EPP do Simples e não optante precisam do percentual de tributos (o governo recusa a nota sem ele).
  if (c && c.opcaoSimples === '1' && !c.percentualTributosSimples) p.push('Informar os tributos federais aproximados % (o contador informa)');
  return p;
}

const LIVRES = ['PENDENTE', 'EMITIDA'] as const;

@Injectable()
export class NfseService {
  private readonly log = new Logger('NFS-e');

  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
    private readonly sefin: TransporteSefin,
    private readonly email: EmailService,
  ) {}

  // ---------------------------------------------------------------- configuração

  async obterConfig(empresaId: string) {
    return this.dbs.comEmpresa(empresaId, async (tx) => publica((await tx.select().from(configNfse))[0]));
  }

  async salvarConfig(autor: Autor, d: DadosConfig) {
    return this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const [antes] = await tx.select().from(configNfse).for('update');
      const [empresa] = await tx.select().from(empresas).where(eq(empresas.id, autor.empresaId));
      const { certificado, ...campos } = d;
      const extra: Partial<typeof configNfse.$inferInsert> = {};
      if (certificado) {
        let cert: CertificadoA1;
        try {
          cert = abrirCertificado(certificado.pfx, certificado.senha);
        } catch (e: any) {
          throw new BadRequestException(e.message);
        }
        if (cert.validoAte < new Date()) throw new BadRequestException(`Este certificado venceu em ${cert.validoAte.toLocaleDateString('pt-BR')}.`);
        // e-CNPJ da matriz serve para as filiais: confere só a raiz (8 primeiros dígitos).
        if (cert.documento?.length === 14 && cert.documento.slice(0, 8) !== empresa.cnpj.slice(0, 8))
          throw new BadRequestException(`Este certificado é do CNPJ ${cert.documento}, e a empresa é ${empresa.cnpj}.`);
        Object.assign(extra, {
          certificadoCifrado: cifrar({ pfx: certificado.pfx.replace(/^data:[^,]*,/, '').replace(/\s/g, ''), senha: certificado.senha }),
          certificadoTitular: cert.titular.slice(0, 200),
          certificadoDocumento: cert.documento,
          certificadoValidade: cert.validoAte,
        });
      } else if (certificado === null) {
        Object.assign(extra, { certificadoCifrado: null, certificadoTitular: null, certificadoDocumento: null, certificadoValidade: null });
      }
      const valores = { ...campos, ...extra, atualizadoEm: new Date() };
      const [depois] = antes
        ? await tx.update(configNfse).set(valores).where(eq(configNfse.id, antes.id)).returning()
        : await tx
            .insert(configNfse)
            .values({ ...valores, empresaId: autor.empresaId })
            .returning();
      await this.auditoria.registrar(tx, autor, antes ? 'ALTERAR' : 'CRIAR', 'config_nfse', depois.id, antes ? publica(antes) : null, {
        ...publica(depois),
        ...(certificado !== undefined ? { certificadoAlterado: true } : {}),
      });
      return publica(depois);
    });
  }

  /** Confere tudo e faz uma consulta de verdade ao governo com o certificado (não emite nada). */
  async testar(empresaId: string) {
    const c = await this.dbs.comEmpresa(empresaId, async (tx) => (await tx.select().from(configNfse))[0]);
    const etapas: { nome: string; ok: boolean; detalhe: string }[] = [];
    const falta = pendencias(c);
    etapas.push({ nome: 'Dados fiscais', ok: !falta.length, detalhe: falta.length ? `Falta: ${falta.join('; ')}.` : 'Tudo preenchido.' });
    if (!c?.certificadoCifrado) return { ok: false, etapas };
    let cert: CertificadoA1;
    try {
      cert = this.certificado(c);
      etapas.push({ nome: 'Certificado', ok: cert.validoAte > new Date(), detalhe: `${cert.titular}, válido até ${cert.validoAte.toLocaleDateString('pt-BR')}.` });
    } catch (e: any) {
      etapas.push({ nome: 'Certificado', ok: false, detalhe: e.message });
      return { ok: false, etapas };
    }
    const amb = c.ambiente as Ambiente;
    const nomeAmb = amb === 'producao' ? 'produção' : 'produção restrita (testes)';
    try {
      // Consulta uma DPS que não existe: se o governo aceitar o certificado, responde "não encontrada".
      const r = await this.sefin.enviar(amb, 'GET', `dps/DPS${'0'.repeat(42)}`, cert);
      const ok = r.status !== 403 && r.status !== 401 && r.status < 500;
      etapas.push({ nome: `Conexão com a NFS-e Nacional (${nomeAmb})`, ok, detalhe: ok ? 'O governo aceitou o certificado.' : mensagensDeErro(r) });
    } catch (e: any) {
      etapas.push({ nome: `Conexão com a NFS-e Nacional (${nomeAmb})`, ok: false, detalhe: `Não foi possível falar com o governo: ${e?.message ?? 'erro de rede'}.` });
    }
    return { ok: etapas.every((e) => e.ok), etapas };
  }

  private certificado(c: Config): CertificadoA1 {
    const { pfx, senha } = decifrar<{ pfx: string; senha: string }>(c.certificadoCifrado!);
    return abrirCertificado(pfx, senha);
  }

  // ---------------------------------------------------------------- consulta

  async listar(empresaId: string, f: { busca?: string; status?: string; lancamentoId?: string; pagina?: number; porPagina?: number }) {
    const porPagina = Math.min(f.porPagina ?? 50, 200);
    const pagina = Math.max(f.pagina ?? 1, 1);
    return this.dbs.comEmpresa(empresaId, async (tx) => {
      const filtros = [
        f.status ? inArray(notasServico.status, f.status.split(',') as Nota['status'][]) : undefined,
        f.lancamentoId ? eq(notasServico.lancamentoId, f.lancamentoId) : undefined,
        f.busca ? or(ilike(pessoas.nome, `%${f.busca}%`), ilike(notasServico.descricao, `%${f.busca}%`), eq(notasServico.numero, f.busca.trim())) : undefined,
      ].filter(Boolean);
      const where = filtros.length ? and(...filtros) : undefined;
      const dados = await tx
        .select({
          id: notasServico.id,
          numero: notasServico.numero,
          numeroDps: notasServico.numeroDps,
          serie: notasServico.serie,
          chaveAcesso: notasServico.chaveAcesso,
          ambiente: notasServico.ambiente,
          status: notasServico.status,
          valor: notasServico.valor,
          descricao: notasServico.descricao,
          erro: notasServico.erro,
          documento: notasServico.documento,
          emitidaEm: notasServico.emitidaEm,
          criadoEm: notasServico.criadoEm,
          lancamentoId: notasServico.lancamentoId,
          contratoId: notasServico.contratoId,
          osId: notasServico.osId,
          cliente: { id: pessoas.id, nome: pessoas.nome },
        })
        .from(notasServico)
        .innerJoin(pessoas, eq(pessoas.id, notasServico.pessoaId))
        .where(where)
        .orderBy(desc(notasServico.criadoEm))
        .limit(porPagina)
        .offset((pagina - 1) * porPagina);
      const [{ total }] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(notasServico)
        .innerJoin(pessoas, eq(pessoas.id, notasServico.pessoaId))
        .where(where);
      return { dados, total, pagina, porPagina };
    });
  }

  async obter(empresaId: string, id: string) {
    return this.dbs.comEmpresa(empresaId, async (tx) => {
      const [n] = await tx.select().from(notasServico).where(eq(notasServico.id, id));
      if (!n) throw new NotFoundException('Nota não encontrada');
      const [p] = await tx.select({ id: pessoas.id, nome: pessoas.nome, documento: pessoas.documento }).from(pessoas).where(eq(pessoas.id, n.pessoaId));
      return { ...n, cliente: p };
    });
  }

  // ---------------------------------------------------------------- envio

  /** Manda a NFS-e autorizada para o cliente por e-mail, com o XML anexado. */
  async enviarEmail(autor: Autor, id: string, d: { para?: string[] } = {}): Promise<Mensagem> {
    const { n, p, e } = await this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const [n] = await tx.select().from(notasServico).where(eq(notasServico.id, id));
      if (!n) throw new NotFoundException('Nota não encontrada');
      if (n.status !== 'EMITIDA' || !n.xmlNfse) throw new BadRequestException('Só dá para enviar notas autorizadas pelo governo');
      const [p] = await tx.select().from(pessoas).where(eq(pessoas.id, n.pessoaId));
      const [e] = await tx.select().from(empresas).where(eq(empresas.id, autor.empresaId));
      return { n, p, e };
    });
    const empresa = e.nomeFantasia || e.razaoSocial;
    const cliente = p.nomeFantasia || p.nome;
    const teste = n.ambiente !== 'producao';
    const valor = Number(n.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
    const linhas = [
      `Olá, ${cliente}.`,
      '',
      `Segue a nota fiscal de serviço (NFS-e) nº ${n.numero}${teste ? ' (ambiente de testes, sem valor fiscal)' : ''}.`,
      '',
      `Referente a: ${n.descricao}`,
      `Valor: ${valor}`,
      `Chave de acesso: ${n.chaveAcesso}`,
      ...(teste ? [] : [`Consulte a nota em: ${urlConsultaPublica(n.chaveAcesso!)}`]),
      '',
      'O arquivo XML da nota vai anexado.',
      'Qualquer dúvida, é só responder este e-mail.',
      '',
      empresa,
    ];
    return this.email.enviar(autor, {
      pessoaId: p.id,
      lancamentoId: n.lancamentoId,
      para: d.para?.length ? d.para : listaDeEmails(p.emailCobranca || p.email),
      assunto: `${empresa}: nota fiscal de serviço nº ${n.numero}`,
      texto: linhas.join('\n'),
      anexos: [{ nome: `NFSe-${n.numero}-${n.chaveAcesso}.xml`, conteudo: n.xmlNfse!, tipo: 'application/xml' }],
    });
  }

  // ---------------------------------------------------------------- emissão

  /**
   * Chamado junto com o boleto do contrato. Só emite se o contrato pede a nota (escolha feita
   * no cadastro de cada contrato). Nunca lança erro: a falha fica registrada na nota ou no log.
   */
  async emitirAutomatica(empresaId: string, lancamentoId: string): Promise<Nota | null> {
    try {
      const deve = await this.dbs.comEmpresa(empresaId, async (tx) => {
        const [l] = await tx.select().from(lancamentos).where(eq(lancamentos.id, lancamentoId));
        if (!l || l.origem !== 'CONTRATO' || !l.contratoId) return false;
        const [ct] = await tx.select({ nota: contratos.notaFiscal }).from(contratos).where(eq(contratos.id, l.contratoId));
        return ct?.nota === 'NFSE';
      });
      if (!deve) return null;
      return await this.emitir({ id: null, empresaId }, lancamentoId);
    } catch (e: any) {
      this.log.warn(`Empresa ${empresaId}, lançamento ${lancamentoId}: NFS-e não emitida: ${e.message}`);
      return null;
    }
  }

  /** Emite a NFS-e de uma conta a receber (mensalidade, OS faturada, conta lançada à mão). */
  async emitir(autor: Autor, lancamentoId: string): Promise<Nota> {
    return this.emitirNota(autor, async (tx) => {
      const [l] = await tx.select().from(lancamentos).where(eq(lancamentos.id, lancamentoId)).for('update');
      if (!l) throw new NotFoundException('Lançamento não encontrado');
      if (l.tipo !== 'RECEBER' || l.status === 'CANCELADO') throw new BadRequestException('Só dá para emitir nota de contas a receber que não foram canceladas');
      return { documento: await this.documentoDaConta(tx, l), lancamentoId: l.id, contratoId: l.contratoId, osDaConta: l.origem === 'OS' ? l.origemId : null, pessoaId: l.pessoaId, valor: l.valor, descricao: l.descricao, servico: await this.codigoDoServico(tx, l.contratoId) };
    });
  }

  /** Nota avulsa: sem conta a receber nem contrato (cliente, serviço, descrição e valor na hora). */
  async emitirAvulsa(autor: Autor, d: { pessoaId: string; itemId?: string | null; descricao: string; valor: string; codigoTributacao?: string | null }): Promise<Nota> {
    return this.emitirNota(autor, async (tx) => {
      const [p] = await tx.select({ id: pessoas.id }).from(pessoas).where(eq(pessoas.id, d.pessoaId));
      if (!p) throw new BadRequestException('Cliente não encontrado');
      let servico: { codigo: string; nbs: string | null } | null = null;
      if (d.itemId) {
        const [it] = await tx.select({ codigo: itens.codigoServico, nbs: itens.nbs }).from(itens).where(eq(itens.id, d.itemId));
        if (!it) throw new BadRequestException('Serviço não encontrado');
        servico = this.lerCodigo(it);
      }
      if (d.codigoTributacao) servico = { codigo: d.codigoTributacao, nbs: servico?.nbs ?? null };
      return { documento: 'Nota avulsa', lancamentoId: null, contratoId: null, pessoaId: p.id, valor: d.valor, descricao: d.descricao, servico };
    });
  }

  /**
   * Dados da nota de uma OS: cliente, serviços (descrição), valor dos serviços (com a parte
   * proporcional do desconto) e código do primeiro serviço que tiver. Usado para "Emitir agora"
   * e para preencher a tela de emissão.
   */
  async dadosDaOs(empresaId: string, osId: string) {
    return this.dbs.comEmpresa(empresaId, async (tx) => {
      const d = await this.lerOs(tx, osId);
      const [cliente] = await tx.select({ id: pessoas.id, nome: pessoas.nome, documento: pessoas.documento }).from(pessoas).where(eq(pessoas.id, d.pessoaId));
      const [c] = await tx.select({ ambiente: configNfse.ambiente }).from(configNfse);
      const existente = c ? await this.notaVivaDaOs(tx, osId, c.ambiente) : null;
      return {
        osId,
        numeroOs: d.numeroOs,
        cliente,
        descricao: d.descricao,
        valor: d.valor,
        codigoTributacao: d.servico?.codigo ?? null,
        notaExistente: existente ? { id: existente.id, numero: existente.numero, status: existente.status } : null,
      };
    });
  }

  /** Emite a NFS-e de uma OS. Sem ajustes, usa os dados da OS; da tela de emissão, vem revisada. */
  async emitirDaOs(autor: Autor, osId: string, ajustes: AjustesOs = {}): Promise<Nota> {
    return this.emitirNota(autor, async (tx) => {
      const d = await this.lerOs(tx, osId, true);
      let servico = d.servico;
      if (ajustes.codigoTributacao) servico = { codigo: ajustes.codigoTributacao, nbs: servico?.nbs ?? null };
      const valor = ajustes.valor ?? d.valor;
      const recusa = Number(valor) > 0 ? undefined : 'A OS não tem serviços com valor: a NFS-e é só dos serviços (produtos vão na NF-e).';
      return { recusa, documento: `OS ${d.numeroOs}`, lancamentoId: null, contratoId: d.contratoId, osId, pessoaId: d.pessoaId, valor, descricao: ajustes.descricao ?? d.descricao, servico };
    });
  }

  private async lerOs(tx: Tx, osId: string, travar = false) {
    const q = tx.select().from(ordensServico).where(eq(ordensServico.id, osId));
    const [o] = travar ? await q.for('update') : await q;
    if (!o || o.excluidaEm) throw new NotFoundException('OS não encontrada');
    if (o.status === 'CANCELADA') throw new BadRequestException('Esta OS está cancelada');
    if (o.status === 'AGRUPADA') throw new BadRequestException('Esta OS foi agrupada em outra: emita a nota pela OS nova');
    const its = await tx
      .select({ tipo: osItens.tipo, descricao: osItens.descricao, quantidade: osItens.quantidade, valorUnitario: osItens.valorUnitario, codigo: itens.codigoServico, nbs: itens.nbs })
      .from(osItens)
      .leftJoin(itens, eq(itens.id, osItens.itemId))
      .where(eq(osItens.osId, osId));
    const centavos = (x: { quantidade: string; valorUnitario: string }) => Math.round(Number(x.quantidade) * Number(x.valorUnitario) * 100);
    const servicos = its.filter((i) => i.tipo === 'SERVICO');
    const total = its.reduce((t, i) => t + centavos(i), 0);
    const totalServicos = servicos.reduce((t, i) => t + centavos(i), 0);
    // O desconto da OS é dividido entre serviços e produtos na proporção de cada um.
    const desconto = total > 0 ? Math.round((Math.round(Number(o.desconto) * 100) * totalServicos) / total) : 0;
    const valor = (Math.max(0, totalServicos - desconto) / 100).toFixed(2);
    const nomes = servicos.map((i) => (Number(i.quantidade) !== 1 ? `${Number(i.quantidade).toLocaleString('pt-BR')} x ${i.descricao}` : i.descricao));
    const descricao = `OS ${o.numero}${nomes.length ? ` - ${nomes.join('; ')}` : ''}`.slice(0, 2000);
    return {
      numeroOs: o.numero,
      pessoaId: o.clienteId,
      contratoId: o.contratoId,
      valor,
      descricao,
      servico: servicos.map((i) => this.lerCodigo(i)).find(Boolean) ?? null,
    };
  }

  /** Nome do documento de uma conta a receber: OS nº, pedido nº, contrato ou a própria conta. */
  private async documentoDaConta(tx: Tx, l: typeof lancamentos.$inferSelect): Promise<string> {
    const parcela = l.totalParcelas && l.totalParcelas > 1 ? ` (parcela ${l.parcela}/${l.totalParcelas})` : '';
    if (l.origem === 'OS' && l.origemId) {
      const [o] = await tx.select({ numero: ordensServico.numero }).from(ordensServico).where(eq(ordensServico.id, l.origemId));
      if (o) return `OS ${o.numero}${parcela}`;
    }
    if (l.origem === 'PEDIDO' && l.origemId) {
      const [p] = await tx.select({ numero: pedidos.numero }).from(pedidos).where(eq(pedidos.id, l.origemId));
      if (p) return `Pedido ${p.numero}${parcela}`;
    }
    if (l.origem === 'CONTRATO') return `Contrato · ${l.descricao}`;
    return `Conta a receber · ${l.descricao}`;
  }

  /** Nota viva da OS: emitida pela própria OS ou pela conta a receber que ela gerou. */
  private async notaVivaDaOs(tx: Tx, osId: string, ambiente: string): Promise<Nota | null> {
    const contas = tx.select({ id: lancamentos.id }).from(lancamentos).where(and(eq(lancamentos.origem, 'OS'), eq(lancamentos.origemId, osId)));
    const [n] = await tx
      .select()
      .from(notasServico)
      .where(and(eq(notasServico.ambiente, ambiente), inArray(notasServico.status, [...LIVRES]), or(eq(notasServico.osId, osId), inArray(notasServico.lancamentoId, contas))));
    return n ?? null;
  }

  /**
   * Monta, assina e grava a nota como PENDENTE (com o XML assinado) antes de chamar o governo,
   * para nunca perder uma nota que tenha sido gerada lá. Depois transmite.
   */
  private async emitirNota(
    autor: Autor,
    origem: (tx: Tx) => Promise<Origem>,
  ): Promise<Nota> {
    // Erros do próprio ERP (configuração, documento) dizem que são do ERP e de qual documento.
    let documento = '';
    const preparo = await this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const o = await origem(tx);
      const [tom] = await tx.select({ nome: pessoas.nome }).from(pessoas).where(eq(pessoas.id, o.pessoaId));
      documento = `${o.documento}${tom ? ` · ${tom.nome}` : ''}`.slice(0, 200);
      if (o.recusa) throw new BadRequestException(o.recusa);
      const [c] = await tx.select().from(configNfse).for('update');
      const falta = pendencias(c);
      if (falta.length) throw new BadRequestException(`Configure a NFS-e antes de emitir: ${falta.join('; ')}.`);
      const ambiente = c.ambiente as Ambiente;
      if (o.lancamentoId) {
        const [viva] = await tx
          .select()
          .from(notasServico)
          .where(and(eq(notasServico.lancamentoId, o.lancamentoId), eq(notasServico.ambiente, ambiente), inArray(notasServico.status, [...LIVRES])));
        if (viva) return { jaExiste: viva };
      }
      if (o.osDaConta) {
        const [daOs] = await tx
          .select({ numero: notasServico.numero })
          .from(notasServico)
          .where(and(eq(notasServico.osId, o.osDaConta), eq(notasServico.ambiente, ambiente), inArray(notasServico.status, [...LIVRES])));
        if (daOs) throw new BadRequestException(`A OS desta conta já tem NFS-e${daOs.numero ? ` (nº ${daOs.numero})` : ''}, emitida pela tela da OS.`);
      }
      if (o.osId) {
        const viva = await this.notaVivaDaOs(tx, o.osId, ambiente);
        if (viva) return { jaExiste: viva };
      }

      const [empresa] = await tx.select().from(empresas).where(eq(empresas.id, autor.empresaId));
      const [tomador] = await tx.select().from(pessoas).where(eq(pessoas.id, o.pessoaId));
      const codigoTributacao = o.servico?.codigo ?? c.codigoTributacao!;

      // Tentativa anterior recusada pelo governo para o mesmo documento: a DPS recusada não fica
      // registrada lá, então a nova tentativa reaproveita o mesmo número (e a mesma linha da lista).
      const doMesmo = o.lancamentoId ? eq(notasServico.lancamentoId, o.lancamentoId) : o.osId ? eq(notasServico.osId, o.osId) : undefined;
      const [recusada] = doMesmo
        ? await tx
            .select()
            .from(notasServico)
            .where(and(doMesmo, eq(notasServico.ambiente, ambiente), eq(notasServico.status, 'ERRO'), eq(notasServico.serie, c.serie)))
            .orderBy(desc(notasServico.criadoEm))
            .limit(1)
            .for('update')
        : [];

      // Senão, reserva um número novo (cada ambiente tem a sua sequência).
      let numero = recusada?.numeroDps;
      if (!recusada) {
        const campoNumero = ambiente === 'producao' ? configNfse.proximoNumeroProducao : configNfse.proximoNumeroHomologacao;
        [{ numero }] = await tx
          .update(configNfse)
          .set(ambiente === 'producao' ? { proximoNumeroProducao: sql`${campoNumero} + 1` } : { proximoNumeroHomologacao: sql`${campoNumero} + 1` })
          .where(eq(configNfse.id, c.id))
          .returning({ numero: sql<number>`${campoNumero} - 1` });
      }

      const cert = this.certificado(c);
      const dps = montarDps({
        ambiente,
        leiaute: leiauteDo(ambiente),
        // Um minuto antes: o governo recusa DPS com horário à frente do relógio dele.
        emitidaEm: new Date(Date.now() - 60_000),
        serie: c.serie,
        numero: numero!,
        competencia: hoje(),
        prestador: {
          cnpj: empresa.cnpj,
          // Só a IM da tela da NFS-e: a maioria dos municípios não tem cadastro no CNC NFS-e e
          // recusa a nota com IM (E0120). Por isso não usamos a IM do cadastro da empresa.
          inscricaoMunicipal: c.inscricaoMunicipal,
          codigoMunicipio: c.codigoMunicipio!,
          telefone: empresa.telefone,
          email: empresa.email,
          opcaoSimples: c.opcaoSimples as '1' | '2' | '3',
          regimeApuracaoSimples: c.regimeApuracaoSimples,
          regimeEspecial: c.regimeEspecial,
        },
        tomador: tomador.documento
          ? {
              documento: tomador.documento,
              nome: tomador.nome,
              endereco: tomador.codigoIbge && tomador.cep && tomador.logradouro ? { codigoIbge: tomador.codigoIbge, cep: tomador.cep, logradouro: tomador.logradouro, numero: tomador.numero, complemento: tomador.complemento, bairro: tomador.bairro } : null,
              telefone: tomador.telefone,
              email: tomador.emailCobranca || tomador.email,
            }
          : null,
        servico: { codigoMunicipioPrestacao: c.codigoMunicipio!, codigoTributacao, codigoNbs: o.servico?.nbs || c.codigoNbs, descricao: o.descricao },
        valores: { valor: o.valor, issRetido: c.issRetido, aliquotaIss: c.aliquotaIss, percentualTributosSimples: c.percentualTributosSimples },
      });
      const xmlDps = assinarXml(dps.xml, 'infDPS', cert);
      const valores = {
        lancamentoId: o.lancamentoId,
        contratoId: o.contratoId,
        osId: o.osId ?? null,
        documento,
        pessoaId: o.pessoaId,
        valor: o.valor,
        descricao: o.descricao,
        codigoTributacao,
        xmlDps,
        usuarioId: autor.id,
      };
      const [nota] = recusada
        ? await tx
            .update(notasServico)
            .set({ ...valores, idDps: dps.id, status: 'PENDENTE', erro: null, atualizadoEm: new Date() })
            .where(eq(notasServico.id, recusada.id))
            .returning()
        : await tx
            .insert(notasServico)
            .values({ ...valores, empresaId: autor.empresaId, ambiente, serie: c.serie, numeroDps: numero!, idDps: dps.id })
            .returning();
      await this.auditoria.registrar(tx, autor, recusada ? 'ALTERAR' : 'CRIAR', 'nota_servico', nota.id, recusada ? { status: 'ERRO', erro: recusada.erro } : null, {
        idDps: dps.id,
        valor: o.valor,
        ambiente,
        avulsa: !o.lancamentoId && !o.osId,
        osId: o.osId ?? undefined,
        novaTentativa: !!recusada || undefined,
      });
      return { nota, cert };
    }).catch((e) => {
      if (e instanceof BadRequestException || e instanceof NotFoundException) {
        const msg = (e.getResponse() as any)?.message ?? e.message;
        const texto = `${PELO_ERP}${documento ? ` (${documento})` : ''}: ${Array.isArray(msg) ? msg.join('; ') : msg}`;
        throw e instanceof NotFoundException ? new NotFoundException(texto) : new BadRequestException(texto);
      }
      throw e;
    });
    if ('jaExiste' in preparo) return preparo.jaExiste!;
    return this.transmitir(autor, preparo.nota, preparo.cert);
  }

  private lerCodigo(x: { codigo: string | null; nbs: string | null }) {
    const codigo = (x.codigo ?? '').replace(/\D/g, '');
    const nbs = (x.nbs ?? '').replace(/\D/g, '');
    return codigo.length === 6 ? { codigo, nbs: nbs.length === 9 ? nbs : null } : null;
  }

  /** Código de tributação (6 dígitos) e NBS do primeiro serviço do contrato que tiver o código. */
  private async codigoDoServico(tx: Tx, contratoId: string | null): Promise<{ codigo: string; nbs: string | null } | null> {
    if (!contratoId) return null;
    const r = await tx
      .select({ codigo: itens.codigoServico, nbs: itens.nbs })
      .from(contratoItens)
      .innerJoin(itens, eq(itens.id, contratoItens.itemId))
      .where(eq(contratoItens.contratoId, contratoId));
    return r.map((x) => this.lerCodigo(x)).find(Boolean) ?? null;
  }

  /** Manda a DPS assinada e grava o resultado. Sem resposta do governo, a nota fica PENDENTE. */
  private async transmitir(autor: Autor, nota: Nota, cert: CertificadoA1): Promise<Nota> {
    let r: RespostaHttp;
    try {
      r = await this.sefin.enviar(nota.ambiente as Ambiente, 'POST', 'nfse', cert, { dpsXmlGZipB64: compactar(nota.xmlDps!) });
    } catch (e: any) {
      return this.gravar(autor, nota, { erro: `Sem resposta do governo: ${e?.message ?? 'erro de rede'}. Use "Atualizar" para conferir.` });
    }
    if (r.status >= 200 && r.status < 300 && r.corpo?.chaveAcesso) return this.gravar(autor, nota, this.dadosEmitida(r.corpo));
    // A DPS já tinha entrado (ex.: resposta perdida da primeira vez): busca a nota.
    if (/E0014|já existe|ja existe/i.test(mensagensDeErro(r))) return this.atualizar(autor, nota.id);
    if (r.status >= 500) return this.gravar(autor, nota, { erro: `O governo teve uma falha (${mensagensDeErro(r)}). Use "Atualizar" para tentar de novo.` });
    return this.gravar(autor, nota, { status: 'ERRO', erro: `${PELO_GOVERNO}: ${comoResolver(mensagensDeErro(r))}`.slice(0, 2000) });
  }

  private dadosEmitida(corpo: any): Partial<Nota> {
    const xml = corpo.nfseXmlGZipB64 ? descompactar(corpo.nfseXmlGZipB64) : null;
    const lido = xml ? lerNfse(xml) : null;
    return { status: 'EMITIDA', erro: null, chaveAcesso: corpo.chaveAcesso, numero: lido?.numero ?? null, xmlNfse: xml, emitidaEm: lido?.dataProcessamento ? new Date(lido.dataProcessamento) : new Date() };
  }

  private gravar(autor: Autor, nota: Nota, dados: Partial<Nota>): Promise<Nota> {
    return this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const [n] = await tx
        .update(notasServico)
        .set({ ...dados, atualizadoEm: new Date() })
        .where(eq(notasServico.id, nota.id))
        .returning();
      if (dados.status && dados.status !== nota.status)
        await this.auditoria.registrar(tx, autor, dados.status === 'EMITIDA' ? 'EMITIR' : 'ALTERAR', 'nota_servico', n.id, { status: nota.status }, { status: n.status, numero: n.numero, chaveAcesso: n.chaveAcesso, erro: n.erro });
      return n;
    });
  }

  /**
   * Nota PENDENTE (o governo não respondeu): pergunta ao governo se a DPS entrou.
   * Se entrou, busca a nota; se não, manda de novo a mesma DPS (mesmo número, sem nota em dobro).
   */
  async atualizar(autor: Autor, id: string): Promise<Nota> {
    const { nota, c } = await this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const [nota] = await tx.select().from(notasServico).where(eq(notasServico.id, id));
      if (!nota) throw new NotFoundException('Nota não encontrada');
      const [c] = await tx.select().from(configNfse);
      return { nota, c };
    });
    if (nota.status !== 'PENDENTE') return nota;
    if (!c?.certificadoCifrado) throw new BadRequestException('Envie o certificado digital antes.');
    const cert = this.certificado(c);
    const amb = nota.ambiente as Ambiente;
    const r = await this.sefin.enviar(amb, 'GET', `dps/${nota.idDps}`, cert).catch((e) => {
      throw new BadRequestException(`Não foi possível falar com o governo: ${e?.message ?? 'erro de rede'}`);
    });
    if (r.status === 200 && r.corpo?.chaveAcesso) {
      const n = await this.sefin.enviar(amb, 'GET', `nfse/${r.corpo.chaveAcesso}`, cert);
      return this.gravar(autor, nota, this.dadosEmitida(n.status === 200 ? n.corpo : { chaveAcesso: r.corpo.chaveAcesso }));
    }
    if (r.status === 404) return this.transmitir(autor, nota, cert);
    return this.gravar(autor, nota, { erro: mensagensDeErro(r) });
  }

  /** Cancela a NFS-e no governo (evento de cancelamento). Precisa do motivo. */
  async cancelar(autor: Autor, id: string, d: { codigoMotivo: '1' | '2' | '9'; motivo: string }): Promise<Nota> {
    const { nota, c, cnpj } = await this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const [nota] = await tx.select().from(notasServico).where(eq(notasServico.id, id));
      if (!nota) throw new NotFoundException('Nota não encontrada');
      const [c] = await tx.select().from(configNfse);
      const [e] = await tx.select({ cnpj: empresas.cnpj }).from(empresas).where(eq(empresas.id, autor.empresaId));
      return { nota, c, cnpj: e.cnpj };
    });
    if (nota.status === 'CANCELADA') return nota;
    if (nota.status !== 'EMITIDA' || !nota.chaveAcesso) {
      // Nota que nunca foi autorizada: só sai da lista de pendências.
      if (nota.status === 'ERRO') return this.gravar(autor, nota, { status: 'CANCELADA', canceladaEm: new Date(), motivoCancelamento: d.motivo });
      throw new BadRequestException('Esta nota ainda não foi autorizada pelo governo. Use "Atualizar" primeiro.');
    }
    if (!c?.certificadoCifrado) throw new BadRequestException('Envie o certificado digital antes.');
    const cert = this.certificado(c);
    const ev = montarCancelamento({ ambiente: nota.ambiente as Ambiente, emitidoEm: new Date(Date.now() - 60_000), cnpj, chaveAcesso: nota.chaveAcesso, codigoMotivo: d.codigoMotivo, motivo: d.motivo, leiaute: leiauteDo(nota.ambiente as Ambiente) });
    const r = await this.sefin
      .enviar(nota.ambiente as Ambiente, 'POST', `nfse/${nota.chaveAcesso}/eventos`, cert, { pedidoRegistroEventoXmlGZipB64: compactar(assinarXml(ev.xml, 'infPedReg', cert)) })
      .catch((e) => {
        throw new BadRequestException(`Não foi possível falar com o governo: ${e?.message ?? 'erro de rede'}`);
      });
    if (r.status < 200 || r.status >= 300) throw new BadRequestException(`O governo (Sefin Nacional) não cancelou a nota: ${comoResolver(mensagensDeErro(r))}`);
    return this.gravar(autor, nota, { status: 'CANCELADA', canceladaEm: new Date(), motivoCancelamento: d.motivo });
  }
}

/** Página pública do governo onde o cliente confere a nota pela chave de acesso. */
export const urlConsultaPublica = (chave: string) => `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${chave}`;
