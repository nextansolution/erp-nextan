import { BadRequestException, Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { and, asc, count, desc, eq, gte, inArray, lte, SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { hoje } from '../common/datas';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { cobrancas, lancamentos, pessoas } from '../db/schema';
import { CobrancaService } from './cobranca.service';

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
  pagina: z.coerce.number().int().min(1).default(1),
  porPagina: z.coerce.number().int().min(1).max(200).default(50),
});
const avulsoSchema = z.object({
  tipo: z.enum(['RECEBER', 'PAGAR']),
  pessoaId: z.uuid(),
  descricao: z.string().trim().min(2).max(300),
  valor,
  vencimento: dataIso,
  categoria: z.string().max(80).nullable().optional(),
});
const baixaSchema = z.object({ valorPago: valor.optional(), pagoEm: dataIso.optional() });
const emitirSchema = z.object({ contaBancariaId: z.uuid().nullable().optional() });

/** Contas a receber e a pagar (o básico; o financeiro completo vem na Fase 4). */
@Controller('lancamentos')
export class LancamentosController {
  constructor(
    private readonly dbs: DbService,
    private readonly cobranca: CobrancaService,
    private readonly auditoria: AuditoriaService,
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
      const where = and(...conds);
      const [tot] = await tx
        .select({ total: count(), soma: sql<string>`coalesce(sum(${lancamentos.valor}), 0)` })
        .from(lancamentos)
        .where(where);
      const dados = await tx
        .select({
          l: lancamentos,
          pessoa: { id: pessoas.id, nome: pessoas.nome, nomeFantasia: pessoas.nomeFantasia },
          cobranca: sql<any>`(select json_build_object('id', c.id, 'status', c.status, 'provedor', c.provedor, 'linhaDigitavel', c.linha_digitavel, 'pixCopiaCola', c.pix_copia_cola, 'urlPdf', c.url_pdf, 'erro', c.erro)
                     from cobrancas c where c.lancamento_id = ${lancamentos.id} order by c.criado_em desc limit 1)`,
        })
        .from(lancamentos)
        .innerJoin(pessoas, eq(pessoas.id, lancamentos.pessoaId))
        .where(where)
        .orderBy(f.status === 'PAGO' ? desc(lancamentos.pagoEm) : asc(lancamentos.vencimento))
        .limit(f.porPagina)
        .offset((f.pagina - 1) * f.porPagina);
      return {
        dados: dados.map((d) => ({ ...d.l, pessoa: d.pessoa, cobranca: d.cobranca })),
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

  @Post()
  @Perfis('FINANCEIRO')
  avulso(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(avulsoSchema)) d: z.infer<typeof avulsoSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [p] = await tx.select().from(pessoas).where(eq(pessoas.id, d.pessoaId));
      if (!p) throw new BadRequestException('Cliente/fornecedor não encontrado');
      const [l] = await tx
        .insert(lancamentos)
        .values({ ...d, origem: 'AVULSO', empresaId: u.empresaId })
        .returning();
      await this.auditoria.registrar(tx, u, 'CRIAR', 'lancamento', l.id, null, l);
      return l;
    });
  }

  /** Emite (ou reemite em outro banco) o boleto/Pix. `contaBancariaId` escolhe o banco na hora. */
  @Post(':id/cobrar')
  @Perfis('FINANCEIRO')
  cobrar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(emitirSchema)) d: z.infer<typeof emitirSchema>) {
    return this.cobranca.emitir(u, id, d.contaBancariaId);
  }

  @Post(':id/baixa')
  @HttpCode(200)
  @Perfis('FINANCEIRO')
  baixa(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(baixaSchema)) d: z.infer<typeof baixaSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [l] = await tx.select().from(lancamentos).where(eq(lancamentos.id, id));
      if (!l) throw new BadRequestException('Lançamento não encontrado');
      return this.cobranca.baixar(tx, u, id, d.valorPago ?? l.valor, d.pagoEm ?? hoje());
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
}
