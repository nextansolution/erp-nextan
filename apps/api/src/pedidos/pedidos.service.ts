import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, or, SQL, sql } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { dividir } from '../common/datas';
import { datasFaturamento, validarMeio } from '../pagamento/pagamento';
import { DbService, Tx } from '../db/db.service';
import { auditoria, contasBancarias, itens, lancamentos, pedidoItens, pedidos, pessoas, usuarios } from '../db/schema';
import { CobrancaService } from '../financeiro/cobranca.service';
import { Faturar } from '../os/os.schemas';
import { AlterarPedido, CriarPedido, FiltroPedidos, StatusPedido, TRANSICOES_PEDIDO } from './pedidos.schemas';

const subtotalPedido = sql<string>`coalesce((select sum(round(i.quantidade * i.valor_unitario, 2)) from pedido_itens i where i.pedido_id = "pedidos"."id"), 0)::numeric(14,2)::text`;
const NOME_STATUS: Record<StatusPedido, string> = { ORCAMENTO: 'orçamento', APROVADO: 'aprovado', FATURADO: 'faturado', CANCELADO: 'cancelado' };

@Injectable()
export class PedidosService {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
    private readonly cobranca: CobrancaService,
  ) {}

  listar(u: UsuarioLogado, f: FiltroPedidos) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const conds: SQL[] = [];
      if (f.status) conds.push(eq(pedidos.status, f.status));
      if (f.clienteId) conds.push(eq(pedidos.clienteId, f.clienteId));
      if (f.busca) {
        const t = `%${f.busca}%`;
        const n = Number(f.busca.replace(/\D/g, ''));
        conds.push(or(ilike(pessoas.nome, t), ilike(pessoas.nomeFantasia, t), ...(n ? [eq(pedidos.numero, n)] : []))!);
      }
      const where = conds.length ? and(...conds) : undefined;
      const [{ total }] = await tx.select({ total: count() }).from(pedidos).innerJoin(pessoas, eq(pessoas.id, pedidos.clienteId)).where(where);
      const dados = await tx
        .select({
          id: pedidos.id,
          numero: pedidos.numero,
          status: pedidos.status,
          validade: pedidos.validade,
          previsaoEntrega: pedidos.previsaoEntrega,
          criadoEm: pedidos.criadoEm,
          total: sql<string>`(${subtotalPedido}::numeric - ${pedidos.desconto} + ${pedidos.frete})::numeric(14,2)::text`,
          cliente: { id: pessoas.id, nome: pessoas.nome, nomeFantasia: pessoas.nomeFantasia },
        })
        .from(pedidos)
        .innerJoin(pessoas, eq(pessoas.id, pedidos.clienteId))
        .where(where)
        .orderBy(desc(pedidos.numero))
        .limit(f.porPagina)
        .offset((f.pagina - 1) * f.porPagina);
      return { dados, total, pagina: f.pagina, porPagina: f.porPagina };
    });
  }

  /** Usuários ativos da empresa (usuarios não tem RLS: filtro manual). */
  vendedores(u: UsuarioLogado) {
    return this.dbs.db
      .select({ id: usuarios.id, nome: usuarios.nome })
      .from(usuarios)
      .where(and(eq(usuarios.empresaId, u.empresaId), eq(usuarios.ativo, true), inArray(usuarios.perfil, ['ADMIN', 'OPERACIONAL', 'FINANCEIRO'])))
      .orderBy(asc(usuarios.nome));
  }

  obter(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, (tx) => this.carregar(tx, id));
  }

  async carregar(tx: Tx, id: string) {
    const [p] = await tx.select({ pedido: pedidos, subtotal: subtotalPedido }).from(pedidos).where(eq(pedidos.id, id));
    if (!p) throw new NotFoundException('Pedido não encontrado');
    const lista = await tx.select().from(pedidoItens).where(eq(pedidoItens.pedidoId, id)).orderBy(asc(pedidoItens.descricao));
    const [cliente] = await tx
      .select({ id: pessoas.id, nome: pessoas.nome, nomeFantasia: pessoas.nomeFantasia, documento: pessoas.documento, telefone: pessoas.telefone, email: pessoas.email })
      .from(pessoas)
      .where(eq(pessoas.id, p.pedido.clienteId));
    const [vendedor] = p.pedido.vendedorId
      ? await tx.select({ id: usuarios.id, nome: usuarios.nome }).from(usuarios).where(and(eq(usuarios.id, p.pedido.vendedorId), eq(usuarios.empresaId, p.pedido.empresaId)))
      : [];
    const faturamento = await tx
      .select({ id: lancamentos.id, valor: lancamentos.valor, vencimento: lancamentos.vencimento, status: lancamentos.status, descricao: lancamentos.descricao })
      .from(lancamentos)
      .where(and(eq(lancamentos.origem, 'PEDIDO'), eq(lancamentos.origemId, id)))
      .orderBy(asc(lancamentos.vencimento));
    const historico = await tx
      .select({ acao: auditoria.acao, depois: auditoria.depois, criadoEm: auditoria.criadoEm, usuarioId: auditoria.usuarioId })
      .from(auditoria)
      .where(and(eq(auditoria.entidade, 'pedido'), eq(auditoria.entidadeId, id)))
      .orderBy(asc(auditoria.criadoEm));
    const total = (Number(p.subtotal) - Number(p.pedido.desconto) + Number(p.pedido.frete)).toFixed(2);
    return { ...p.pedido, subtotal: p.subtotal, total, itens: lista, cliente, vendedor: vendedor ?? null, faturamento, historico };
  }

  criar(u: UsuarioLogado, d: CriarPedido) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      await this.validar(tx, u, d.clienteId, d);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('pedido_numero:' || ${u.empresaId}))`);
      const [{ ultimo }] = await tx.select({ ultimo: sql<number>`coalesce(max(${pedidos.numero}), 0)::int` }).from(pedidos);
      const { itens: lista, ...campos } = d;
      const [p] = await tx
        .insert(pedidos)
        .values({ ...campos, vendedorId: campos.vendedorId ?? u.id, numero: ultimo + 1, empresaId: u.empresaId })
        .returning();
      await tx.insert(pedidoItens).values(lista.map((i) => ({ ...i, empresaId: u.empresaId, pedidoId: p.id })));
      await this.auditoria.registrar(tx, u, 'CRIAR', 'pedido', p.id, null, { numero: p.numero, status: p.status, itens: lista.length });
      return this.carregar(tx, p.id);
    });
  }

  alterar(u: UsuarioLogado, id: string, d: AlterarPedido) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(pedidos).where(eq(pedidos.id, id)).for('update');
      if (!antes) throw new NotFoundException('Pedido não encontrado');
      if (antes.status === 'FATURADO' || antes.status === 'CANCELADO') throw new BadRequestException(`Pedido ${NOME_STATUS[antes.status]} não pode ser alterado`);
      await this.validar(tx, u, antes.clienteId, d);
      const { itens: lista, ...campos } = d;
      const [depois] = await tx
        .update(pedidos)
        .set({ ...campos, atualizadoEm: new Date() })
        .where(eq(pedidos.id, id))
        .returning();
      if (lista) {
        await tx.delete(pedidoItens).where(eq(pedidoItens.pedidoId, id));
        await tx.insert(pedidoItens).values(lista.map((i) => ({ ...i, empresaId: u.empresaId, pedidoId: id })));
      }
      await this.auditoria.registrar(tx, u, 'ALTERAR', 'pedido', id, antes, depois);
      return this.carregar(tx, id);
    });
  }

  mudarStatus(u: UsuarioLogado, id: string, status: StatusPedido) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(pedidos).where(eq(pedidos.id, id)).for('update');
      if (!antes) throw new NotFoundException('Pedido não encontrado');
      if (antes.status === status) return this.carregar(tx, id);
      if (!TRANSICOES_PEDIDO[antes.status].includes(status)) throw new BadRequestException(`Não dá para passar de ${NOME_STATUS[antes.status]} para ${NOME_STATUS[status]}`);
      await tx
        .update(pedidos)
        .set({ status, aprovadoEm: status === 'APROVADO' ? new Date() : status === 'ORCAMENTO' ? null : antes.aprovadoEm, atualizadoEm: new Date() })
        .where(eq(pedidos.id, id));
      await this.auditoria.registrar(tx, u, status === 'CANCELADO' ? 'CANCELAR' : 'ALTERAR', 'pedido', id, { status: antes.status }, { status });
      return this.carregar(tx, id);
    });
  }

  /** Fatura um pedido aprovado: gera as contas a receber e, se pedido, já emite o boleto/Pix. */
  async faturar(u: UsuarioLogado, id: string, d: Faturar) {
    const criados = await this.dbs.comEmpresa(u.empresaId, async (tx) => {
      await tx.select({ id: pedidos.id }).from(pedidos).where(eq(pedidos.id, id)).for('update');
      const p = await this.carregar(tx, id);
      if (p.status !== 'APROVADO') throw new BadRequestException('Aprove o pedido antes de faturar');
      if (Number(p.total) <= 0) throw new BadRequestException('Pedido sem valor a cobrar');
      if (d.contaBancariaId) {
        const [c] = await tx.select({ id: contasBancarias.id }).from(contasBancarias).where(eq(contasBancarias.id, d.contaBancariaId));
        if (!c) throw new BadRequestException('Conta bancária não encontrada');
      }
      const datas = datasFaturamento(d);
      const valores = dividir(p.total, datas.length);
      const ids: string[] = [];
      for (let i = 0; i < datas.length; i++) {
        const [l] = await tx
          .insert(lancamentos)
          .values({
            empresaId: u.empresaId,
            tipo: 'RECEBER',
            origem: 'PEDIDO',
            origemId: id,
            pessoaId: p.clienteId,
            descricao: `Pedido ${p.numero}${datas.length > 1 ? ` (${i + 1}/${datas.length})` : ''}`,
            valor: valores[i],
            vencimento: datas[i],
            categoria: 'Vendas',
            contaBancariaId: d.contaBancariaId ?? null,
            parcela: datas.length > 1 ? i + 1 : null,
            totalParcelas: datas.length > 1 ? datas.length : null,
          })
          .returning();
        await this.auditoria.registrar(tx, u, 'CRIAR', 'lancamento', l.id, null, l);
        ids.push(l.id);
      }
      await tx.update(pedidos).set({ status: 'FATURADO', atualizadoEm: new Date() }).where(eq(pedidos.id, id));
      await this.auditoria.registrar(tx, u, 'ALTERAR', 'pedido', id, { status: 'APROVADO' }, { status: 'FATURADO', total: p.total, parcelas: datas.length });
      return ids;
    });
    // A emissão fala com o banco: fica fora da transação.
    const cobrancas = [];
    if (d.emitirCobranca) for (const lid of criados) cobrancas.push(await this.cobranca.emitir(u, lid, d.contaBancariaId));
    return { ...(await this.obter(u, id)), cobrancas };
  }

  private async validar(tx: Tx, u: UsuarioLogado, clienteId: string, d: Partial<CriarPedido>) {
    // Meio de pagamento escolhido: as datas saem dele (as do calendário deixam de valer).
    if (await validarMeio(tx, d.meioPagamentoId)) d.vencimentos = null;
    const [c] = await tx.select({ id: pessoas.id, ehCliente: pessoas.ehCliente }).from(pessoas).where(eq(pessoas.id, clienteId));
    if (!c || !c.ehCliente) throw new BadRequestException('Cliente não encontrado');
    if (d.vendedorId) {
      const [v] = await tx.select({ id: usuarios.id }).from(usuarios).where(and(eq(usuarios.id, d.vendedorId), eq(usuarios.empresaId, u.empresaId), eq(usuarios.ativo, true)));
      if (!v) throw new BadRequestException('Vendedor não encontrado');
    }
    const ids = (d.itens ?? []).map((i) => i.itemId).filter((x): x is string => !!x);
    if (ids.length) {
      const achados = await tx.select({ id: itens.id }).from(itens).where(inArray(itens.id, ids));
      if (achados.length !== new Set(ids).size) throw new BadRequestException('Item do catálogo não encontrado');
    }
  }
}
