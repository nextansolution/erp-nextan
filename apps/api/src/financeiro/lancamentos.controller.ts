import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, lte, or, SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { dividir, hoje, somarMeses } from '../common/datas';
import { ZodPipe } from '../common/zod.pipe';
import { DbService, Tx } from '../db/db.service';
import { cobrancas, contasBancarias, lancamentos, pessoas } from '../db/schema';
import { listaDeEmails } from '../email/email.service';
import { BoletoWhatsappService } from '../whatsapp/boleto-whatsapp';
import { BoletoEmailService } from './boleto-email';
import { CobrancaService } from './cobranca.service';
import { DadosEstorno, EstornoService, estornoSchema } from './estorno';

const dataIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data no formato AAAA-MM-DD');
const valor = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === 'number' ? v : Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v)))
  .refine((v) => Number.isFinite(v) && v > 0, 'Valor inválido')
  .transform((v) => v.toFixed(2));

const filtroSchema = z.object({
  tipo: z.enum(['RECEBER', 'PAGAR']).default('RECEBER'),
  status: z.enum(['ABERTO', 'PAGO', 'CANCELADO', 'VENCIDO']).optional(),
  pessoaId: z.uuid().optional(),
  contratoId: z.uuid().optional(),
  de: dataIso.optional(),
  ate: dataIso.optional(),
  busca: z.string().trim().max(100).optional(),
  categoria: z.string().trim().max(80).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(50),
});
const texto = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => v || null);
const camposLancamento = {
  descricao: z.string().trim().min(2).max(300),
  valor,
  vencimento: dataIso,
  categoria: texto(80),
  documento: texto(60),
  /** Aceita a linha digitável com pontos e espaços; guarda só os dígitos. */
  codigoBarras: texto(80).transform((v) => (v ? v.replace(/\D/g, '') || null : null)).refine((v) => !v || v.length <= 60, 'Código de barras inválido'),
  observacoes: texto(2000),
  contaBancariaId: z.uuid().nullable().optional(),
};
export const avulsoSchema = z.object({
  tipo: z.enum(['RECEBER', 'PAGAR']),
  pessoaId: z.uuid(),
  ...camposLancamento,
  /** Quantas parcelas mensais (1 = à vista). */
  parcelas: z.coerce.number().int().min(1, 'Mínimo 1 parcela').max(60, 'Máximo 60 parcelas').default(1),
  /** O valor informado é de cada parcela ou o total a dividir. */
  modoValor: z.enum(['PARCELA', 'TOTAL']).default('PARCELA'),
});
const alterarSchema = z.object(camposLancamento).partial();
/**
 * Despesa do dia a dia (gasolina, almoço, boleto de fornecedor), do jeito que chega
 * pelo WhatsApp ou pelo assistente. Sem fornecedor, vai para "Despesas diversas".
 */
export const despesaSchema = z.object({
  descricao: z.string().trim().min(2).max(300),
  valor,
  /** Dia do gasto (quando já foi pago) ou vencimento (quando ainda vai pagar). */
  data: dataIso,
  pago: z.boolean().default(true),
  pessoaId: z.uuid().nullable().optional(),
  categoria: camposLancamento.categoria,
  documento: camposLancamento.documento,
  codigoBarras: camposLancamento.codigoBarras,
  observacoes: camposLancamento.observacoes,
  contaBancariaId: camposLancamento.contaBancariaId,
});
export const FORNECEDOR_DIVERSOS = 'Despesas diversas';
export const baixaSchema = z.object({ valorPago: valor.optional(), pagoEm: dataIso.optional(), contaBancariaId: z.uuid().nullable().optional() });

export { dividir };
const emitirSchema = z.object({ contaBancariaId: z.uuid().nullable().optional(), enviarEmail: z.boolean().optional() });
export const enviarEmailSchema = z.object({
  /** Opcional: outros destinatários só para este envio ("a@x.com; b@y.com"). Vazio = e-mail de cobrança do cliente. */
  para: z
    .string()
    .trim()
    .max(600)
    .optional()
    .transform((v) => (v ? listaDeEmails(v) : undefined))
    .refine((v) => v === undefined || v.length > 0, 'Informe ao menos um e-mail válido'),
});

/** Contas a receber e a pagar (o básico; o financeiro completo vem na Fase 4). */
@Controller('lancamentos')
export class LancamentosController {
  constructor(
    private readonly dbs: DbService,
    private readonly cobranca: CobrancaService,
    private readonly auditoria: AuditoriaService,
    private readonly boletoEmail: BoletoEmailService,
    private readonly boletoWhatsapp: BoletoWhatsappService,
    private readonly estorno: EstornoService,
  ) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(filtroSchema)) f: z.infer<typeof filtroSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const conds: SQL[] = [eq(lancamentos.tipo, f.tipo)];
      if (f.status === 'VENCIDO') conds.push(eq(lancamentos.status, 'ABERTO'), sql`${lancamentos.vencimento} < ${hoje()}`);
      else if (f.status) conds.push(eq(lancamentos.status, f.status));
      if (f.pessoaId) conds.push(eq(lancamentos.pessoaId, f.pessoaId));
      if (f.contratoId) conds.push(eq(lancamentos.contratoId, f.contratoId));
      if (f.de) conds.push(gte(lancamentos.vencimento, f.de));
      if (f.ate) conds.push(lte(lancamentos.vencimento, f.ate));
      if (f.categoria) conds.push(eq(lancamentos.categoria, f.categoria));
      if (f.busca) {
        const t = `%${f.busca}%`;
        conds.push(or(ilike(lancamentos.descricao, t), ilike(pessoas.nome, t), ilike(pessoas.nomeFantasia, t), ilike(lancamentos.documento, t))!);
      }
      const where = and(...conds);
      const [tot] = await tx
        .select({ total: count(), soma: sql<string>`coalesce(sum(${lancamentos.valor}), 0)` })
        .from(lancamentos)
        .innerJoin(pessoas, eq(pessoas.id, lancamentos.pessoaId))
        .where(where);
      const dados = await tx
        .select({
          l: lancamentos,
          pessoa: { id: pessoas.id, nome: pessoas.nome, nomeFantasia: pessoas.nomeFantasia },
          cobranca: sql<any>`(select json_build_object('id', c.id, 'status', c.status, 'provedor', c.provedor, 'linhaDigitavel', c.linha_digitavel, 'pixCopiaCola', c.pix_copia_cola, 'urlPdf', c.url_pdf, 'erro', c.erro)
                     from cobrancas c where c.lancamento_id = ${lancamentos.id} order by c.criado_em desc limit 1)`,
          email: sql<any>`(select json_build_object('id', m.id, 'status', m.status, 'para', m.para, 'erro', m.erro, 'criadoEm', m.criado_em)
                     from mensagens m where m.lancamento_id = ${lancamentos.id} and m.direcao = 'SAIDA' and m.canal = 'EMAIL' order by m.criado_em desc limit 1)`,
          respostasNaoLidas: sql<number>`(select count(*)::int from mensagens m where m.lancamento_id = ${lancamentos.id} and m.direcao = 'ENTRADA' and m.lida_em is null)`,
          // NFS-e viva da conta (ou da OS que gerou a conta): a lista mostra "NFS-e nº X" no lugar de "Emitir nota fiscal".
          nota: sql<any>`(select json_build_object('id', n.id, 'numero', n.numero, 'status', n.status, 'numeroDps', n.numero_dps)
                     from notas_servico n where n.status in ('EMITIDA', 'PENDENTE')
                       and (n.lancamento_id = ${lancamentos.id} or (${lancamentos.origem} = 'OS' and n.os_id = ${lancamentos.origemId}))
                     order by n.criado_em desc limit 1)`,
        })
        .from(lancamentos)
        .innerJoin(pessoas, eq(pessoas.id, lancamentos.pessoaId))
        .where(where)
        .orderBy(f.status === 'PAGO' ? desc(lancamentos.pagoEm) : asc(lancamentos.vencimento))
        .limit(f.porPagina)
        .offset((f.pagina - 1) * f.porPagina);
      return {
        dados: dados.map((d) => ({ ...d.l, pessoa: d.pessoa, cobranca: d.cobranca, email: d.email, respostasNaoLidas: d.respostasNaoLidas, nota: d.nota })),
        total: tot.total,
        soma: tot.soma,
        pagina: f.pagina,
        porPagina: f.porPagina,
      };
    });
  }

  @Get(':id/cobrancas')
  historico(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.dbs.comEmpresa(u.empresaId, (tx) => tx.select().from(cobrancas).where(eq(cobrancas.lancamentoId, id)).orderBy(desc(cobrancas.criadoEm)));
  }

  /** Categorias já usadas, para sugerir no formulário. */
  @Get('categorias')
  categorias(@Usuario() u: UsuarioLogado, @Query('tipo') tipo?: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const linhas = await tx
        .selectDistinct({ c: lancamentos.categoria })
        .from(lancamentos)
        .where(and(eq(lancamentos.tipo, tipo === 'RECEBER' ? 'RECEBER' : 'PAGAR'), isNotNull(lancamentos.categoria)))
        .orderBy(asc(lancamentos.categoria));
      return linhas.map((l) => l.c);
    });
  }

  /** Lançamento avulso: conta a pagar (fornecedor) ou a receber, à vista ou parcelado. */
  @Post()
  @Perfis('FINANCEIRO')
  avulso(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(avulsoSchema)) d: z.infer<typeof avulsoSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [p] = await tx.select().from(pessoas).where(eq(pessoas.id, d.pessoaId));
      if (!p) throw new BadRequestException('Cliente/fornecedor não encontrado');
      if (d.tipo === 'PAGAR' && !p.ehFornecedor) throw new BadRequestException(`${p.nome} não está marcado como fornecedor`);
      if (d.tipo === 'RECEBER' && !p.ehCliente) throw new BadRequestException(`${p.nome} não está marcado como cliente`);
      await this.validarConta(tx, d.contaBancariaId);
      const { parcelas: n, modoValor, ...campos } = d;
      const valores = modoValor === 'TOTAL' ? dividir(d.valor, n) : Array(n).fill(d.valor);
      const grupoId = n > 1 ? randomUUID() : null;
      const criados = [];
      for (let i = 0; i < n; i++) {
        const [l] = await tx
          .insert(lancamentos)
          .values({
            ...campos,
            descricao: n > 1 ? `${d.descricao} (${i + 1}/${n})` : d.descricao,
            valor: valores[i],
            // Sempre a partir do 1º vencimento, para não perder o dia 31 em meses curtos.
            vencimento: somarMeses(d.vencimento, i),
            origem: 'AVULSO',
            empresaId: u.empresaId,
            grupoId,
            parcela: n > 1 ? i + 1 : null,
            totalParcelas: n > 1 ? n : null,
          })
          .returning();
        await this.auditoria.registrar(tx, u, 'CRIAR', 'lancamento', l.id, null, l);
        criados.push(l);
      }
      return { ...criados[0], parcelas: criados };
    });
  }

  /** Despesa avulsa: já paga (gasolina, almoço) ou a pagar (boleto de fornecedor). */
  @Post('despesa')
  @Perfis('FINANCEIRO')
  despesa(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(despesaSchema)) d: z.infer<typeof despesaSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      let pessoaId = d.pessoaId ?? null;
      if (pessoaId) {
        const [p] = await tx.select().from(pessoas).where(eq(pessoas.id, pessoaId));
        if (!p) throw new BadRequestException('Fornecedor não encontrado');
        if (!p.ehFornecedor) throw new BadRequestException(`${p.nome} não está marcado como fornecedor`);
      } else {
        // Fornecedor genérico, criado uma vez por empresa, para gastos sem nota de um fornecedor cadastrado.
        const [diversos] = await tx
          .select({ id: pessoas.id })
          .from(pessoas)
          .where(and(eq(pessoas.nome, FORNECEDOR_DIVERSOS), eq(pessoas.ehFornecedor, true)))
          .limit(1);
        if (diversos) pessoaId = diversos.id;
        else {
          const [novo] = await tx
            .insert(pessoas)
            .values({ empresaId: u.empresaId, tipoPessoa: 'PJ', nome: FORNECEDOR_DIVERSOS, ehCliente: false, ehFornecedor: true, observacoes: 'Criado pelo ERP para despesas sem fornecedor cadastrado.' })
            .returning();
          await this.auditoria.registrar(tx, u, 'CRIAR', 'pessoa', novo.id, null, novo);
          pessoaId = novo.id;
        }
      }
      await this.validarConta(tx, d.contaBancariaId);
      const { data, pago, pessoaId: _, ...campos } = d;
      const [l] = await tx
        .insert(lancamentos)
        .values({
          ...campos,
          empresaId: u.empresaId,
          tipo: 'PAGAR',
          origem: 'AVULSO',
          pessoaId,
          vencimento: data,
          ...(pago ? { status: 'PAGO' as const, valorPago: d.valor, pagoEm: data } : {}),
        })
        .returning();
      await this.auditoria.registrar(tx, u, 'CRIAR', 'lancamento', l.id, null, l);
      return l;
    });
  }

  /** Corrige um lançamento ainda em aberto. */
  @Patch(':id')
  @Perfis('FINANCEIRO')
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarSchema)) d: z.infer<typeof alterarSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(lancamentos).where(eq(lancamentos.id, id)).for('update');
      if (!antes) throw new NotFoundException('Lançamento não encontrado');
      if (antes.status !== 'ABERTO') throw new BadRequestException('Só lançamentos em aberto podem ser alterados');
      if (antes.origem === 'CONTRATO' && (d.valor || d.vencimento)) throw new BadRequestException('Parcela de contrato: altere o contrato');
      if ((d.valor && d.valor !== antes.valor) || (d.vencimento && d.vencimento !== antes.vencimento)) {
        const [viva] = await tx.select({ id: cobrancas.id }).from(cobrancas).where(and(eq(cobrancas.lancamentoId, id), inArray(cobrancas.status, ['PENDENTE', 'EMITIDA'])));
        if (viva) throw new BadRequestException('Este lançamento tem boleto emitido: cancele o boleto antes de mudar valor ou vencimento');
      }
      await this.validarConta(tx, d.contaBancariaId);
      const [depois] = await tx
        .update(lancamentos)
        .set({ ...d, atualizadoEm: new Date() })
        .where(eq(lancamentos.id, id))
        .returning();
      await this.auditoria.registrar(tx, u, 'ALTERAR', 'lancamento', id, antes, depois);
      if (antes.tipo === 'RECEBER') await this.cobranca.atualizarSituacaoCliente(tx, u, antes.pessoaId, hoje());
      return depois;
    });
  }

  private async validarConta(tx: Tx, contaId?: string | null) {
    if (!contaId) return;
    const [c] = await tx.select({ id: contasBancarias.id }).from(contasBancarias).where(eq(contasBancarias.id, contaId));
    if (!c) throw new BadRequestException('Conta bancária não encontrada');
  }

  /** Pergunta ao banco se o boleto foi pago ou cancelado (quando o aviso automático não chegou). */
  @Post(':id/conferir-banco')
  @HttpCode(200)
  @Perfis('FINANCEIRO')
  conferirBanco(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.cobranca.conferirNoBanco(u, id);
  }

  /** Homologação da Cora: paga o boleto de mentira para testar o aviso e a baixa automática. */
  @Post(':id/simular-pagamento')
  @HttpCode(200)
  @Perfis('ADMIN')
  simularPagamento(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.cobranca.simularPagamento(u, id);
  }

  /** Emite (ou reemite em outro banco) o boleto/Pix. `contaBancariaId` escolhe o banco na hora. */
  @Post(':id/cobrar')
  @Perfis('FINANCEIRO')
  cobrar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(emitirSchema)) d: z.infer<typeof emitirSchema>) {
    return this.cobranca.emitir(u, id, d.contaBancariaId, { enviarEmail: d.enviarEmail });
  }

  /** Manda (ou reenvia) por e-mail o boleto vivo do lançamento. */
  @Post(':id/enviar-email')
  @HttpCode(200)
  @Perfis('FINANCEIRO')
  async enviarEmail(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(enviarEmailSchema)) d: z.infer<typeof enviarEmailSchema>) {
    const [c] = await this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [l] = await tx.select({ id: lancamentos.id }).from(lancamentos).where(eq(lancamentos.id, id));
      if (!l) throw new NotFoundException('Lançamento não encontrado');
      return tx
        .select({ id: cobrancas.id })
        .from(cobrancas)
        .where(and(eq(cobrancas.lancamentoId, id), eq(cobrancas.status, 'EMITIDA')))
        .orderBy(desc(cobrancas.criadoEm))
        .limit(1);
    });
    if (!c) throw new BadRequestException('Este lançamento não tem boleto emitido em aberto: emita a cobrança antes');
    return this.boletoEmail.enviar(u, c.id, { para: d.para });
  }

  /** Manda o boleto vivo do lançamento para o WhatsApp do cliente (só com opt-in). */
  @Post(':id/enviar-whatsapp')
  @HttpCode(200)
  @Perfis('FINANCEIRO')
  enviarWhatsapp(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.boletoWhatsapp.enviar(u, id);
  }

  @Post(':id/baixa')
  @HttpCode(200)
  @Perfis('FINANCEIRO')
  baixa(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(baixaSchema)) d: z.infer<typeof baixaSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [l] = await tx.select().from(lancamentos).where(eq(lancamentos.id, id));
      if (!l) throw new BadRequestException('Lançamento não encontrado');
      await this.validarConta(tx, d.contaBancariaId);
      const pago = await this.cobranca.baixar(tx, u, id, d.valorPago ?? l.valor, d.pagoEm ?? hoje());
      // De qual conta saiu (a pagar) ou em qual entrou (a receber), quando informado.
      if (d.contaBancariaId && d.contaBancariaId !== pago.contaBancariaId) {
        const [x] = await tx.update(lancamentos).set({ contaBancariaId: d.contaBancariaId }).where(eq(lancamentos.id, id)).returning();
        return x;
      }
      return pago;
    });
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  @Perfis('FINANCEIRO')
  cancelar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(lancamentos).where(eq(lancamentos.id, id));
      if (!antes) throw new BadRequestException('Lançamento não encontrado');
      if (antes.status !== 'ABERTO') throw new BadRequestException('Só lançamentos em aberto podem ser cancelados');
      const [depois] = await tx.update(lancamentos).set({ status: 'CANCELADO', atualizadoEm: new Date() }).where(eq(lancamentos.id, id)).returning();
      await this.auditoria.registrar(tx, u, 'CANCELAR', 'lancamento', id, antes, depois);
      // Boleto/Pix ainda vivo no banco é cancelado junto, para o cliente não pagar algo cancelado.
      const vivas = await tx.select().from(cobrancas).where(and(eq(cobrancas.lancamentoId, id), inArray(cobrancas.status, ['PENDENTE', 'EMITIDA'])));
      for (const c of vivas) await this.cobranca.cancelarCobranca(tx, u, c);
      await this.cobranca.atualizarSituacaoCliente(tx, u, antes.pessoaId, hoje());
      if (antes.contratoId) await this.cobranca.reativarSeEmDia(tx, u, antes.contratoId, hoje());
      return depois;
    });
  }

  /** O que o estorno desta conta vai desfazer. Conta de OS ou pedido estorna o documento inteiro. */
  @Get(':id/estorno')
  async previaEstorno(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.estorno.previa(u, await this.estorno.alvoDoLancamento(u, id));
  }

  /** Estorna a conta a receber (recebida ou não), o boleto e a NFS-e; se veio de OS ou pedido, o documento inteiro. */
  @Post(':id/estornar')
  @HttpCode(200)
  @Perfis('FINANCEIRO')
  async estornar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(estornoSchema)) d: DadosEstorno) {
    return this.estorno.estornar(u, await this.estorno.alvoDoLancamento(u, id), d);
  }
}
