import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, or, SQL, sql } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { DbService, Tx } from '../db/db.service';
import { contasBancarias, contratoItens, contratos, itens, pessoas } from '../db/schema';
import type { AlterarContrato, CriarContrato, FiltroContratos } from './contratos.schemas';

/** Soma dos itens do contrato (valor de cada parcela, antes de proporcional). */
export const valorDoContrato = sql<string>`coalesce((select sum(round(ci.quantidade * ci.valor_unitario, 2)) from contrato_itens ci where ci.contrato_id = "contratos"."id"), 0)::numeric(14,2)::text`;

@Injectable()
export class ContratosService {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  listar(u: UsuarioLogado, f: FiltroContratos) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const conds: SQL[] = [];
      if (f.clienteId) conds.push(eq(contratos.clienteId, f.clienteId));
      if (f.status) conds.push(eq(contratos.status, f.status));
      if (f.busca) conds.push(or(ilike(contratos.descricao, `%${f.busca}%`), ilike(pessoas.nome, `%${f.busca}%`), ilike(pessoas.nomeFantasia, `%${f.busca}%`))!);
      const where = conds.length ? and(...conds) : undefined;
      const [{ total }] = await tx.select({ total: count() }).from(contratos).innerJoin(pessoas, eq(pessoas.id, contratos.clienteId)).where(where);
      const dados = await tx
        .select({
          id: contratos.id,
          numero: contratos.numero,
          descricao: contratos.descricao,
          status: contratos.status,
          periodicidade: contratos.periodicidade,
          diaVencimento: contratos.diaVencimento,
          dataInicio: contratos.dataInicio,
          dataFim: contratos.dataFim,
          valor: valorDoContrato,
          cliente: { id: pessoas.id, nome: pessoas.nome, nomeFantasia: pessoas.nomeFantasia },
        })
        .from(contratos)
        .innerJoin(pessoas, eq(pessoas.id, contratos.clienteId))
        .where(where)
        .orderBy(desc(contratos.numero))
        .limit(f.porPagina)
        .offset((f.pagina - 1) * f.porPagina);
      return { dados, total, pagina: f.pagina, porPagina: f.porPagina };
    });
  }

  obter(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, (tx) => this.carregar(tx, id));
  }

  async carregar(tx: Tx, id: string) {
    const [c] = await tx.select({ contrato: contratos, valor: valorDoContrato }).from(contratos).where(eq(contratos.id, id));
    if (!c) throw new NotFoundException('Contrato não encontrado');
    const itensC = await tx.select().from(contratoItens).where(eq(contratoItens.contratoId, id)).orderBy(asc(contratoItens.descricao));
    const [cliente] = await tx
      .select({ id: pessoas.id, nome: pessoas.nome, nomeFantasia: pessoas.nomeFantasia, documento: pessoas.documento })
      .from(pessoas)
      .where(eq(pessoas.id, c.contrato.clienteId));
    return { ...c.contrato, valor: c.valor, cliente, itens: itensC };
  }

  criar(u: UsuarioLogado, d: CriarContrato) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      await this.validarReferencias(tx, d.clienteId, d.contaCobrancaId, d.itens);
      // Numeração sequencial por empresa, travada para não repetir número.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('contratos_numero:' || ${u.empresaId}))`);
      const [{ ultimo }] = await tx.select({ ultimo: sql<number>`coalesce(max(${contratos.numero}), 0)::int` }).from(contratos);
      const { itens: itensD, ...campos } = d;
      const [c] = await tx
        .insert(contratos)
        .values({ ...campos, numero: ultimo + 1, empresaId: u.empresaId, proximoReajuste: d.proximoReajuste ?? (d.indiceReajuste !== 'NENHUM' ? umAnoDepois(d.dataInicio) : null) })
        .returning();
      await tx.insert(contratoItens).values(itensD.map((i) => ({ ...i, contratoId: c.id, empresaId: u.empresaId })));
      const completo = await this.carregar(tx, c.id);
      await this.auditoria.registrar(tx, u, 'CRIAR', 'contrato', c.id, null, completo);
      return completo;
    });
  }

  alterar(u: UsuarioLogado, id: string, d: AlterarContrato) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const antes = await this.carregar(tx, id);
      if (antes.status === 'ENCERRADO' && d.status !== 'ATIVO') throw new BadRequestException('Contrato encerrado não pode ser alterado; reative primeiro');
      await this.validarReferencias(tx, undefined, d.contaCobrancaId, d.itens);
      const { itens: itensD, ...campos } = d;
      if (Object.keys(campos).length) await tx.update(contratos).set({ ...campos, atualizadoEm: new Date() }).where(eq(contratos.id, id));
      if (itensD) {
        await tx.delete(contratoItens).where(eq(contratoItens.contratoId, id));
        await tx.insert(contratoItens).values(itensD.map((i) => ({ ...i, contratoId: id, empresaId: u.empresaId })));
      }
      const depois = await this.carregar(tx, id);
      await this.auditoria.registrar(tx, u, d.status === 'ENCERRADO' ? 'INATIVAR' : 'ALTERAR', 'contrato', id, antes, depois);
      return depois;
    });
  }

  /** Chaves estrangeiras não enxergam RLS: confirma que tudo é desta empresa. */
  private async validarReferencias(tx: Tx, clienteId?: string, contaId?: string | null, itensD?: { itemId?: string | null }[]) {
    const ids = [...new Set((itensD ?? []).map((i) => i.itemId).filter((x): x is string => !!x))];
    if (ids.length) {
      const achados = await tx.select({ id: itens.id }).from(itens).where(inArray(itens.id, ids));
      if (achados.length !== ids.length) throw new BadRequestException('Item do contrato não encontrado');
    }
    if (clienteId) {
      const [c] = await tx.select({ ehCliente: pessoas.ehCliente }).from(pessoas).where(eq(pessoas.id, clienteId));
      if (!c?.ehCliente) throw new BadRequestException('Cliente não encontrado');
    }
    if (contaId) {
      const r = await tx.select({ id: contasBancarias.id }).from(contasBancarias).where(and(inArray(contasBancarias.id, [contaId]), eq(contasBancarias.ativo, true)));
      if (!r.length) throw new BadRequestException('Conta bancária não encontrada ou inativa');
    }
  }
}

function umAnoDepois(d: string) {
  return `${Number(d.slice(0, 4)) + 1}${d.slice(4)}`;
}
