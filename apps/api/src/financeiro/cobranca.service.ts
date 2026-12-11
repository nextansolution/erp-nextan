import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, lte, notExists, sql } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { BancosRegistro } from '../bancos/bancos.registro';
import { decifrar } from '../common/cripto';
import { Data, hoje as hojeBr, somarDias, somarMeses } from '../common/datas';
import { DbService, Tx } from '../db/db.service';
import { cobrancas, contasBancarias, contratos, lancamentos, pessoas, webhookEventos } from '../db/schema';
import { valorDoContrato } from '../contratos/contratos.service';
import { ReajusteService } from '../contratos/reajuste.service';
import { BoletoEmailService } from './boleto-email';
import { calcularParcela } from './faturamento';
import { NfseService } from '../nfse/nfse.service';

type Autor = { id: string | null; empresaId: string };
const SISTEMA = (empresaId: string): Autor => ({ id: null, empresaId });

/** Quantos dias antes do vencimento o boleto é emitido e enviado. */
export const ANTECEDENCIA_EMISSAO_DIAS = 10;

@Injectable()
export class CobrancaService {
  private readonly log = new Logger('Cobrança');

  constructor(
    private readonly dbs: DbService,
    private readonly bancos: BancosRegistro,
    private readonly auditoria: AuditoriaService,
    private readonly reajuste: ReajusteService,
    private readonly boletoEmail: BoletoEmailService,
    private readonly nfse: NfseService,
  ) {}

  /** Cria os lançamentos a receber dos contratos para a competência (idempotente). */
  async gerarParcelas(empresaId: string, competencia: Data) {
    return this.dbs.comEmpresa(empresaId, async (tx) => {
      const ativos = await tx
        .select({ c: contratos, valor: valorDoContrato })
        .from(contratos)
        .where(inArray(contratos.status, ['ATIVO', 'SUSPENSO']));
      const criados: string[] = [];
      for (const { c, valor } of ativos) {
        const p = calcularParcela(c, valor, competencia);
        if (!p) continue;
        const mesAno = `${p.competencia.slice(5, 7)}/${p.competencia.slice(0, 4)}`;
        const [l] = await tx
          .insert(lancamentos)
          .values({
            empresaId,
            tipo: 'RECEBER',
            origem: 'CONTRATO',
            contratoId: c.id,
            competencia: p.competencia,
            pessoaId: c.clienteId,
            descricao: `Contrato ${c.numero} · ${c.descricao} · ${mesAno}${p.proporcional ? ' (proporcional)' : ''}`,
            valor: p.valor,
            vencimento: p.vencimento,
            categoria: 'Mensalidades',
          })
          .onConflictDoNothing()
          .returning({ id: lancamentos.id });
        if (l) {
          criados.push(l.id);
          await this.auditoria.registrar(tx, SISTEMA(empresaId), 'CRIAR', 'lancamento', l.id, null, { contrato: c.numero, ...p });
        }
      }
      return criados;
    });
  }

  /**
   * Escolhe o banco: o informado na hora > o do contrato > o do cliente > o padrão da empresa.
   */
  private async resolverConta(tx: Tx, l: typeof lancamentos.$inferSelect, contaInformada?: string | null) {
    const candidatos: (string | null | undefined)[] = [contaInformada];
    if (l.contratoId) {
      const [c] = await tx.select({ conta: contratos.contaCobrancaId }).from(contratos).where(eq(contratos.id, l.contratoId));
      candidatos.push(c?.conta);
    }
    const [p] = await tx.select({ conta: pessoas.contaCobrancaId }).from(pessoas).where(eq(pessoas.id, l.pessoaId));
    candidatos.push(p?.conta);
    for (const id of candidatos) {
      if (!id) continue;
      const [conta] = await tx.select().from(contasBancarias).where(and(eq(contasBancarias.id, id), eq(contasBancarias.ativo, true)));
      if (conta) return conta;
      if (id === contaInformada) throw new BadRequestException('Conta bancária escolhida não existe ou está inativa');
    }
    const [padrao] = await tx.select().from(contasBancarias).where(and(eq(contasBancarias.padrao, true), eq(contasBancarias.ativo, true)));
    if (!padrao) throw new BadRequestException('Cadastre uma conta bancária padrão antes de emitir cobranças');
    return padrao;
  }

  /**
   * Emite boleto/Pix de um lançamento. Grava PENDENTE antes de chamar o banco,
   * para nunca perder o rastro de uma cobrança criada lá fora.
   */
  async emitir(autor: Autor, lancamentoId: string, contaBancariaId?: string | null, opcoes: { enviarEmail?: boolean } = {}) {
    const c = await this.emitirNoBanco(autor, lancamentoId, contaBancariaId);
    // Mensalidade de contrato: emite a NFS-e junto (se a empresa ligou), antes do e-mail, para o número da nota ir nele.
    if (c.novo && c.cobranca.status === 'EMITIDA') await this.nfse.emitirAutomatica(autor.empresaId, lancamentoId);
    // Boleto novo vai por e-mail para o cliente (se a empresa ligou o envio automático).
    if (!c.novo || c.cobranca.status !== 'EMITIDA' || opcoes.enviarEmail === false) return c.cobranca;
    const envio = await this.boletoEmail.enviar(autor, c.cobranca.id, { automatico: true });
    return { ...c.cobranca, envioEmail: envio && { id: envio.id, status: envio.status, para: envio.para, erro: envio.erro } };
  }

  private async emitirNoBanco(autor: Autor, lancamentoId: string, contaBancariaId?: string | null): Promise<{ cobranca: typeof cobrancas.$inferSelect; novo: boolean }> {
    const preparo = await this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const [l] = await tx.select().from(lancamentos).where(eq(lancamentos.id, lancamentoId)).for('update');
      if (!l) throw new NotFoundException('Lançamento não encontrado');
      if (l.tipo !== 'RECEBER' || l.status !== 'ABERTO') throw new BadRequestException('Só é possível cobrar lançamentos a receber em aberto');

      const vivas = await tx
        .select()
        .from(cobrancas)
        .where(and(eq(cobrancas.lancamentoId, l.id), inArray(cobrancas.status, ['PENDENTE', 'EMITIDA'])));
      const conta = await this.resolverConta(tx, l, contaBancariaId);
      const mesmaConta = vivas.find((c) => c.contaBancariaId === conta.id && c.status === 'EMITIDA' && c.valor === l.valor && c.vencimento === l.vencimento);
      if (mesmaConta) return { jaExiste: mesmaConta };
      if (vivas.some((c) => c.status === 'PENDENTE')) throw new BadRequestException('Já existe uma emissão em andamento para este lançamento');

      const [pagador] = await tx.select().from(pessoas).where(eq(pessoas.id, l.pessoaId));
      // Cadastro sem CPF é aceito, mas o banco exige o documento do pagador.
      if (!pagador.documento) throw new BadRequestException(`Cadastre o ${pagador.tipoPessoa === 'PF' ? 'CPF' : 'CNPJ'} de ${pagador.nome} antes de emitir o boleto`);
      const [nova] = await tx
        .insert(cobrancas)
        .values({ empresaId: autor.empresaId, lancamentoId: l.id, contaBancariaId: conta.id, provedor: conta.provedor, valor: l.valor, vencimento: l.vencimento })
        .returning();
      return { l, conta, pagador, nova, anteriores: vivas };
    });
    if ('jaExiste' in preparo) return { cobranca: preparo.jaExiste!, novo: false };
    const { l, conta, pagador, nova, anteriores } = preparo;

    let resultado: Partial<typeof cobrancas.$inferInsert>;
    try {
      const provedor = this.bancos.obter(conta.provedor);
      const emitida = await provedor.emitir(
        { credenciais: conta.credenciaisCifradas ? decifrar(conta.credenciaisCifradas) : {}, ambiente: conta.ambiente as any },
        {
          referencia: nova.id,
          valor: l.valor,
          vencimento: l.vencimento,
          descricao: l.descricao,
          multaPercentual: conta.multaPercentual,
          jurosMesPercentual: conta.jurosMesPercentual,
          pagador: {
            nome: pagador.nome,
            documento: pagador.documento!,
            email: pagador.emailCobranca ?? pagador.email,
            endereco: { cep: pagador.cep, logradouro: pagador.logradouro, numero: pagador.numero, complemento: pagador.complemento, bairro: pagador.bairro, cidade: pagador.cidade, uf: pagador.uf },
          },
        },
      );
      resultado = { ...emitida, status: 'EMITIDA', erro: null };
    } catch (e: any) {
      this.log.warn(`Falha ao emitir cobrança ${nova.id}: ${e.message}`);
      resultado = { status: 'ERRO', erro: String(e.message ?? e).slice(0, 1000) };
    }

    return this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const [c] = await tx
        .update(cobrancas)
        .set({ ...resultado, atualizadoEm: new Date() })
        .where(eq(cobrancas.id, nova.id))
        .returning();
      await tx.update(lancamentos).set({ contaBancariaId: conta.id, atualizadoEm: new Date() }).where(eq(lancamentos.id, l.id));
      await this.auditoria.registrar(tx, autor, 'EMITIR', 'cobranca', c.id, null, c);
      // Trocou de banco ou de valor: cancela as cobranças antigas para o cliente não pagar duas vezes.
      if (c.status === 'EMITIDA') for (const a of anteriores) await this.cancelarCobranca(tx, autor, a);
      return { cobranca: c, novo: true };
    });
  }

  async cancelarCobranca(tx: Tx, autor: Autor, c: typeof cobrancas.$inferSelect) {
    const [conta] = await tx.select().from(contasBancarias).where(eq(contasBancarias.id, c.contaBancariaId));
    if (c.idExterno) {
      try {
        await this.bancos
          .obter(c.provedor)
          .cancelar({ credenciais: conta.credenciaisCifradas ? decifrar(conta.credenciaisCifradas) : {}, ambiente: conta.ambiente as any }, c.idExterno);
      } catch (e: any) {
        this.log.warn(`Não consegui cancelar ${c.id} no banco: ${e.message}`);
      }
    }
    await tx.update(cobrancas).set({ status: 'CANCELADA', atualizadoEm: new Date() }).where(eq(cobrancas.id, c.id));
    await this.auditoria.registrar(tx, autor, 'CANCELAR', 'cobranca', c.id, c, { status: 'CANCELADA' });
  }

  /** Dá baixa no lançamento (pagamento confirmado pelo banco ou manual). */
  async baixar(tx: Tx, autor: Autor, lancamentoId: string, valorPago: string, pagoEm: Data, cobrancaId?: string) {
    const [antes] = await tx.select().from(lancamentos).where(eq(lancamentos.id, lancamentoId)).for('update');
    if (!antes) throw new NotFoundException('Lançamento não encontrado');
    if (antes.status === 'PAGO') return antes;
    if (antes.status === 'CANCELADO') throw new BadRequestException('Lançamento cancelado');
    const [depois] = await tx
      .update(lancamentos)
      .set({ status: 'PAGO', valorPago, pagoEm, atualizadoEm: new Date() })
      .where(eq(lancamentos.id, lancamentoId))
      .returning();
    await this.auditoria.registrar(tx, autor, 'BAIXA', 'lancamento', lancamentoId, antes, depois);

    // Outras cobranças vivas do mesmo lançamento (ex.: pagou por fora) são canceladas.
    const vivas = await tx
      .select()
      .from(cobrancas)
      .where(and(eq(cobrancas.lancamentoId, lancamentoId), inArray(cobrancas.status, ['PENDENTE', 'EMITIDA'])));
    for (const c of vivas) if (c.id !== cobrancaId) await this.cancelarCobranca(tx, autor, c);

    await this.atualizarSituacaoCliente(tx, autor, antes.pessoaId, hojeBr());
    if (antes.contratoId) await this.reativarSeEmDia(tx, autor, antes.contratoId, hojeBr());
    return depois;
  }

  /** Processa o aviso do banco. Idempotente: o mesmo evento duas vezes não faz nada. */
  async processarWebhook(empresaId: string, contaId: string, token: string, corpo: any, cabecalhos: Record<string, any>) {
    return this.dbs.comEmpresa(empresaId, async (tx) => {
      const [conta] = await tx.select().from(contasBancarias).where(eq(contasBancarias.id, contaId));
      if (!conta || conta.webhookToken !== token) throw new NotFoundException();
      const provedor = this.bancos.obter(conta.provedor);
      const evento = provedor.lerWebhook(corpo, cabecalhos);
      if (!evento) return { ok: true, ignorado: true };
      // Banco que manda aviso sem assinatura (Cora): a palavra final é a consulta ao próprio banco.
      if (provedor.consultar && evento.situacao !== 'OUTRO') {
        const real = await provedor.consultar(this.ctx(conta), evento.idExterno);
        if (real.situacao !== evento.situacao) return { ok: true, ignorado: true, motivo: 'o banco não confirmou o aviso' };
        evento.valorPago = real.valorPago ?? evento.valorPago;
        evento.pagoEm = real.pagoEm ?? evento.pagoEm;
      }

      const [novo] = await tx
        .insert(webhookEventos)
        .values({ empresaId, contaBancariaId: contaId, chave: evento.chave, payload: corpo && Object.keys(corpo).length ? corpo : { ...evento } })
        .onConflictDoNothing()
        .returning({ id: webhookEventos.id });
      if (!novo) return { ok: true, repetido: true };

      const [c] = await tx
        .select()
        .from(cobrancas)
        .where(and(eq(cobrancas.contaBancariaId, contaId), eq(cobrancas.idExterno, evento.idExterno)));
      let resultado = 'cobrança não encontrada';
      if (c && evento.situacao === 'PAGA' && c.status !== 'PAGA') {
        const valorPago = evento.valorPago ?? c.valor;
        const pagoEm = evento.pagoEm ?? hojeBr();
        await tx.update(cobrancas).set({ status: 'PAGA', valorPago, pagoEm, atualizadoEm: new Date() }).where(eq(cobrancas.id, c.id));
        await this.baixar(tx, SISTEMA(empresaId), c.lancamentoId, valorPago, pagoEm, c.id);
        resultado = 'baixa feita';
      } else if (c && evento.situacao === 'CANCELADA' && c.status === 'EMITIDA') {
        await tx.update(cobrancas).set({ status: 'CANCELADA', atualizadoEm: new Date() }).where(eq(cobrancas.id, c.id));
        resultado = 'cobrança cancelada no banco';
      } else if (c) resultado = 'sem mudança';
      await tx.update(webhookEventos).set({ resultado }).where(eq(webhookEventos.id, novo.id));
      return { ok: true, resultado };
    });
  }

  private ctx(conta: typeof contasBancarias.$inferSelect) {
    return { credenciais: conta.credenciaisCifradas ? decifrar(conta.credenciaisCifradas) : {}, ambiente: conta.ambiente as 'homologacao' | 'producao' };
  }

  /** Última cobrança emitida do lançamento, com a conta e o provedor dela. */
  private async cobrancaEmitida(tx: Tx, lancamentoId: string) {
    const [c] = await tx
      .select()
      .from(cobrancas)
      .where(and(eq(cobrancas.lancamentoId, lancamentoId), eq(cobrancas.status, 'EMITIDA')))
      .orderBy(sql`${cobrancas.criadoEm} desc`)
      .limit(1);
    if (!c?.idExterno) throw new BadRequestException('Este lançamento não tem boleto emitido');
    const [conta] = await tx.select().from(contasBancarias).where(eq(contasBancarias.id, c.contaBancariaId));
    return { c, conta, provedor: this.bancos.obter(c.provedor) };
  }

  /**
   * Pergunta ao banco se o boleto já foi pago (ou cancelado) e atualiza o ERP.
   * Serve quando o aviso automático não chegou.
   */
  async conferirNoBanco(autor: Autor, lancamentoId: string) {
    const { c, conta, provedor } = await this.dbs.comEmpresa(autor.empresaId, (tx) => this.cobrancaEmitida(tx, lancamentoId));
    if (!provedor.consultar) throw new BadRequestException('Este banco não permite consultar o boleto pelo ERP');
    const real = await provedor.consultar(this.ctx(conta), c.idExterno!).catch((e) => {
      throw new BadRequestException(e.message);
    });
    return this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const [atual] = await tx.select().from(cobrancas).where(eq(cobrancas.id, c.id)).for('update');
      if (atual.status !== 'EMITIDA') return { situacao: atual.status, mudou: false };
      if (real.situacao === 'PAGA') {
        const valorPago = real.valorPago ?? atual.valor;
        const pagoEm = real.pagoEm ?? hojeBr();
        await tx.update(cobrancas).set({ status: 'PAGA', valorPago, pagoEm, atualizadoEm: new Date() }).where(eq(cobrancas.id, c.id));
        await this.auditoria.registrar(tx, autor, 'ALTERAR', 'cobranca', c.id, { status: 'EMITIDA' }, { status: 'PAGA', valorPago, pagoEm });
        await this.baixar(tx, autor, atual.lancamentoId, valorPago, pagoEm, c.id);
        return { situacao: 'PAGA', mudou: true, valorPago, pagoEm };
      }
      if (real.situacao === 'CANCELADA') {
        await tx.update(cobrancas).set({ status: 'CANCELADA', atualizadoEm: new Date() }).where(eq(cobrancas.id, c.id));
        await this.auditoria.registrar(tx, autor, 'CANCELAR', 'cobranca', c.id, { status: 'EMITIDA' }, { status: 'CANCELADA', motivo: 'cancelado no banco' });
        return { situacao: 'CANCELADA', mudou: true };
      }
      return { situacao: 'EM_ABERTO', mudou: false };
    });
  }

  /** Homologação: paga o boleto de mentira no banco de testes. O aviso do banco faz a baixa. */
  async simularPagamento(autor: Autor, lancamentoId: string) {
    const { c, conta, provedor } = await this.dbs.comEmpresa(autor.empresaId, (tx) => this.cobrancaEmitida(tx, lancamentoId));
    if (conta.ambiente === 'producao' || !provedor.simularPagamento) throw new BadRequestException('Pagamento simulado só existe em conta de homologação da Cora');
    await provedor.simularPagamento(this.ctx(conta), c.idExterno!).catch((e) => {
      throw new BadRequestException(e.message);
    });
    await this.dbs.comEmpresa(autor.empresaId, (tx) => this.auditoria.registrar(tx, autor, 'SIMULAR_PAGAMENTO', 'cobranca', c.id, null, { idExterno: c.idExterno }));
    return { ok: true };
  }

  async atualizarSituacaoCliente(tx: Tx, autor: Autor, pessoaId: string, hoje: Data) {
    const [p] = await tx.select({ situacao: pessoas.situacao }).from(pessoas).where(eq(pessoas.id, pessoaId));
    if (!p || p.situacao === 'INATIVO') return;
    const [{ atrasados }] = await tx
      .select({ atrasados: sql<number>`count(*)::int` })
      .from(lancamentos)
      .where(and(eq(lancamentos.pessoaId, pessoaId), eq(lancamentos.tipo, 'RECEBER'), eq(lancamentos.status, 'ABERTO'), sql`${lancamentos.vencimento} < ${hoje}`));
    const nova = atrasados > 0 ? 'INADIMPLENTE' : 'ATIVO';
    if (nova !== p.situacao) {
      await tx.update(pessoas).set({ situacao: nova, atualizadoEm: new Date() }).where(eq(pessoas.id, pessoaId));
      await this.auditoria.registrar(tx, autor, 'ALTERAR', 'pessoa', pessoaId, { situacao: p.situacao }, { situacao: nova });
    }
  }

  async reativarSeEmDia(tx: Tx, autor: Autor, contratoId: string, hoje: Data) {
    const [c] = await tx.select().from(contratos).where(eq(contratos.id, contratoId));
    if (c?.status !== 'SUSPENSO' || !c.diasParaSuspensao) return;
    const limite = somarDias(hoje, -c.diasParaSuspensao);
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(lancamentos)
      .where(and(eq(lancamentos.contratoId, contratoId), eq(lancamentos.status, 'ABERTO'), lte(lancamentos.vencimento, limite)));
    if (n === 0) {
      await tx.update(contratos).set({ status: 'ATIVO', atualizadoEm: new Date() }).where(eq(contratos.id, contratoId));
      await this.auditoria.registrar(tx, autor, 'REATIVAR', 'contrato', contratoId, { status: 'SUSPENSO' }, { status: 'ATIVO' });
    }
  }

  /**
   * Rotina diária de uma empresa: aplica reajustes vencidos, gera parcelas, emite boletos
   * que vencem em breve, marca inadimplentes e suspende contratos muito atrasados.
   */
  async rotinaDiaria(empresaId: string, hoje: Data = hojeBr()) {
    let reajustados = 0;
    for (const { id } of await this.reajuste.pendentes(empresaId, hoje)) {
      try {
        await this.reajuste.aplicar(SISTEMA(empresaId), id);
        reajustados++;
      } catch (e: any) {
        // Normalmente o índice do mês ainda não saiu: tenta de novo amanhã.
        this.log.warn(`Empresa ${empresaId}, reajuste do contrato ${id}: ${e.message}`);
      }
    }

    const geradas = [...(await this.gerarParcelas(empresaId, hoje)), ...(await this.gerarParcelas(empresaId, somarMeses(hoje, 1)))];

    const paraEmitir = await this.dbs.comEmpresa(empresaId, (tx) =>
      tx
        .select({ id: lancamentos.id })
        .from(lancamentos)
        .where(
          and(
            eq(lancamentos.tipo, 'RECEBER'),
            eq(lancamentos.status, 'ABERTO'),
            eq(lancamentos.origem, 'CONTRATO'),
            lte(lancamentos.vencimento, somarDias(hoje, ANTECEDENCIA_EMISSAO_DIAS)),
            notExists(
              tx
                .select({ x: sql`1` })
                .from(cobrancas)
                .where(and(eq(cobrancas.lancamentoId, lancamentos.id), inArray(cobrancas.status, ['PENDENTE', 'EMITIDA', 'PAGA']))),
            ),
          ),
        ),
    );
    let emitidas = 0;
    let falhas = 0;
    for (const { id } of paraEmitir) {
      try {
        const c = await this.emitir(SISTEMA(empresaId), id);
        if (c?.status === 'EMITIDA') emitidas++;
        else falhas++;
      } catch (e: any) {
        falhas++;
        this.log.warn(`Empresa ${empresaId}, lançamento ${id}: ${e.message}`);
      }
    }

    const suspensos = await this.dbs.comEmpresa(empresaId, async (tx) => {
      const autor = SISTEMA(empresaId);
      const atrasados = await tx
        .selectDistinct({ pessoaId: lancamentos.pessoaId })
        .from(lancamentos)
        .where(and(eq(lancamentos.tipo, 'RECEBER'), inArray(lancamentos.status, ['ABERTO'])));
      for (const { pessoaId } of atrasados) await this.atualizarSituacaoCliente(tx, autor, pessoaId, hoje);
      const inadimplentes = await tx.select({ id: pessoas.id }).from(pessoas).where(eq(pessoas.situacao, 'INADIMPLENTE'));
      for (const { id } of inadimplentes) await this.atualizarSituacaoCliente(tx, autor, id, hoje);

      const candidatos = await tx
        .select()
        .from(contratos)
        .where(and(eq(contratos.status, 'ATIVO'), sql`${contratos.diasParaSuspensao} is not null`));
      let n = 0;
      for (const c of candidatos) {
        const limite = somarDias(hoje, -c.diasParaSuspensao!);
        const [{ q }] = await tx
          .select({ q: sql<number>`count(*)::int` })
          .from(lancamentos)
          .where(and(eq(lancamentos.contratoId, c.id), eq(lancamentos.status, 'ABERTO'), lte(lancamentos.vencimento, limite)));
        if (q > 0) {
          await tx.update(contratos).set({ status: 'SUSPENSO', atualizadoEm: new Date() }).where(eq(contratos.id, c.id));
          await this.auditoria.registrar(tx, autor, 'SUSPENDER', 'contrato', c.id, { status: 'ATIVO' }, { status: 'SUSPENSO', motivo: `atraso de ${c.diasParaSuspensao}+ dias` });
          n++;
        }
      }
      return n;
    });

    return { reajustados, geradas: geradas.length, emitidas, falhas, suspensos };
  }

  /** Empresas ativas (via função SECURITY DEFINER; ver migração 0002). */
  async empresasAtivas(): Promise<string[]> {
    const r = await this.dbs.pool.query<{ id: string }>('select listar_empresas_ativas() as id');
    return r.rows.map((x) => x.id);
  }
}

