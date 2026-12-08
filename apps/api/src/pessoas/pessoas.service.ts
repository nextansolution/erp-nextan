import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, eq, ilike, or, sql, SQL } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { hoje } from '../common/datas';
import { somenteDigitos } from '../common/documento';
import { DbService } from '../db/db.service';
import { contasBancarias, pessoas } from '../db/schema';
import type { Tx } from '../db/db.service';
import type { AlterarPessoa, CriarPessoa, FiltroPessoas } from './pessoas.schemas';

const ehDuplicado = (e: any) => e?.cause?.code === '23505' || e?.code === '23505';

/** Converte o campo `whatsappOptin` (sim/não) nos campos gravados (data e origem). */
function dadosOptin(d: { whatsappOptin?: boolean; whatsappOptinOrigem?: string | null }, atualEm?: Date | null) {
  if (d.whatsappOptin === undefined) return {};
  if (!d.whatsappOptin) return { whatsappOptinEm: null, whatsappOptinOrigem: null };
  return { whatsappOptinEm: atualEm ?? new Date(), whatsappOptinOrigem: d.whatsappOptinOrigem ?? 'cadastro manual' };
}

/** A chave estrangeira não enxerga RLS: confirma que a conta é desta empresa. */
async function validarConta(tx: Tx, contaId?: string | null) {
  if (!contaId) return;
  const [c] = await tx.select({ id: contasBancarias.id }).from(contasBancarias).where(eq(contasBancarias.id, contaId));
  if (!c) throw new BadRequestException('Conta bancária não encontrada');
}

@Injectable()
export class PessoasService {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  listar(u: UsuarioLogado, f: FiltroPessoas) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const conds: SQL[] = [];
      if (f.papel === 'cliente') conds.push(eq(pessoas.ehCliente, true));
      if (f.papel === 'fornecedor') conds.push(eq(pessoas.ehFornecedor, true));
      if (f.papel === 'vendedor') conds.push(eq(pessoas.ehVendedor, true));
      if (f.papel === 'tecnico') conds.push(eq(pessoas.ehTecnico, true));
      if (f.situacao) conds.push(eq(pessoas.situacao, f.situacao));
      if (f.busca) {
        const termo = `%${f.busca}%`;
        const doc = somenteDigitos(f.busca);
        conds.push(
          or(ilike(pessoas.nome, termo), ilike(pessoas.nomeFantasia, termo), ilike(pessoas.email, termo), ...(doc ? [ilike(pessoas.documento, `%${doc}%`)] : []))!,
        );
      }
      const where = conds.length ? and(...conds) : undefined;
      const [{ total }] = await tx.select({ total: count() }).from(pessoas).where(where);
      // Quanto a pessoa deve (a receber vencido), para o alerta vermelho na lista.
      const dados = await tx
        .select({
          p: pessoas,
          vencido: sql<string>`(select coalesce(sum(l.valor), 0)::numeric(14,2)::text from lancamentos l
            where l.pessoa_id = "pessoas"."id" and l.tipo = 'RECEBER' and l.status = 'ABERTO' and l.vencimento < ${hoje()})`,
        })
        .from(pessoas)
        .where(where)
        .orderBy(asc(pessoas.nome))
        .limit(f.porPagina)
        .offset((f.pagina - 1) * f.porPagina);
      return { dados: dados.map((d) => ({ ...d.p, vencido: d.vencido })), total, pagina: f.pagina, porPagina: f.porPagina };
    });
  }

  /** Histórico do cliente/fornecedor: financeiro, contratos, OS e pedidos, numa consulta só. */
  resumo(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [p] = await tx.select({ id: pessoas.id }).from(pessoas).where(eq(pessoas.id, id));
      if (!p) throw new NotFoundException('Cadastro não encontrado');
      const h = hoje();
      const linhas = async (q: SQL) => ((await tx.execute(q)) as any).rows as any[];
      const fin = await linhas(sql`
        select tipo,
          coalesce(sum(valor) filter (where status = 'ABERTO'), 0)::numeric(14,2)::text as aberto,
          coalesce(sum(valor) filter (where status = 'ABERTO' and vencimento < ${h}), 0)::numeric(14,2)::text as vencido,
          count(*) filter (where status = 'ABERTO' and vencimento < ${h})::int as "qtdeVencidos",
          min(vencimento) filter (where status = 'ABERTO' and vencimento < ${h}) as "vencidoDesde",
          coalesce(sum(coalesce(valor_pago, valor)) filter (where status = 'PAGO'), 0)::numeric(14,2)::text as pago
        from lancamentos where pessoa_id = ${id} group by tipo`);
      const zerado = { aberto: '0.00', vencido: '0.00', qtdeVencidos: 0, vencidoDesde: null, pago: '0.00' };
      const porTipo = (t: string) => {
        const { tipo, ...r } = fin.find((f) => f.tipo === t) ?? { tipo: t, ...zerado };
        return r;
      };
      const lancamentos = await linhas(sql`
        select id, tipo, descricao, valor::text, vencimento, status, pago_em as "pagoEm",
          (status = 'ABERTO' and vencimento < ${h}) as vencido
        from lancamentos where pessoa_id = ${id} and status <> 'CANCELADO'
        order by (status = 'ABERTO') desc, vencimento desc limit 10`);
      // Serviços contratados: ativos primeiro, com os itens, valor por período, vencimento e reajuste.
      const contratos = await linhas(sql`
        select c.id, c.numero, c.descricao, c.status, c.periodicidade, c.dia_vencimento as "diaVencimento",
          c.data_inicio as "dataInicio", c.data_fim as "dataFim", c.proximo_reajuste as "proximoReajuste", c.indice_reajuste as "indiceReajuste",
          coalesce((select sum(round(i.quantidade * i.valor_unitario, 2)) from contrato_itens i where i.contrato_id = c.id), 0)::numeric(14,2)::text as valor,
          coalesce((select json_agg(json_build_object('descricao', i.descricao, 'quantidade', i.quantidade::text, 'valor', round(i.quantidade * i.valor_unitario, 2)::text) order by i.descricao)
            from contrato_itens i where i.contrato_id = c.id), '[]') as itens
        from contratos c where c.cliente_id = ${id}
        order by (c.status = 'ATIVO') desc, (c.status = 'SUSPENSO') desc, c.numero desc limit 10`);
      const os = await linhas(sql`
        select o.id, o.numero, o.status, o.criado_em as "criadoEm",
          (coalesce((select sum(round(i.quantidade * i.valor_unitario, 2)) from os_itens i where i.os_id = o.id), 0) - o.desconto)::numeric(14,2)::text as total
        from ordens_servico o where o.cliente_id = ${id} and o.excluida_em is null order by o.numero desc limit 10`);
      const pedidos = await linhas(sql`
        select pd.id, pd.numero, pd.status, pd.criado_em as "criadoEm",
          (coalesce((select sum(round(i.quantidade * i.valor_unitario, 2)) from pedido_itens i where i.pedido_id = pd.id), 0) - pd.desconto + pd.frete)::numeric(14,2)::text as total
        from pedidos pd where pd.cliente_id = ${id} order by pd.numero desc limit 10`);
      const [n] = await linhas(sql`select
          (select count(*)::int from contratos where cliente_id = ${id}) as contratos,
          (select count(*)::int from ordens_servico where cliente_id = ${id} and excluida_em is null) as os,
          (select count(*)::int from pedidos where cliente_id = ${id}) as pedidos`);
      return { receber: porTipo('RECEBER'), pagar: porTipo('PAGAR'), lancamentos, contratos, os, pedidos, totais: n };
    });
  }

  obter(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [p] = await tx.select().from(pessoas).where(eq(pessoas.id, id));
      if (!p) throw new NotFoundException('Cadastro não encontrado');
      return p;
    });
  }

  async criar(u: UsuarioLogado, d: CriarPessoa) {
    const { whatsappOptin, ...campos } = d;
    try {
      return await this.dbs.comEmpresa(u.empresaId, async (tx) => {
        await validarConta(tx, d.contaCobrancaId);
        const [p] = await tx
          .insert(pessoas)
          .values({ ...campos, ...dadosOptin(d), empresaId: u.empresaId })
          .returning();
        await this.auditoria.registrar(tx, u, 'CRIAR', 'pessoa', p.id, null, p);
        return p;
      });
    } catch (e) {
      if (ehDuplicado(e)) throw new ConflictException('Já existe um cadastro com este CPF/CNPJ');
      throw e;
    }
  }

  async alterar(u: UsuarioLogado, id: string, d: AlterarPessoa) {
    const { whatsappOptin, ...campos } = d;
    try {
      return await this.dbs.comEmpresa(u.empresaId, async (tx) => {
        const [antes] = await tx.select().from(pessoas).where(eq(pessoas.id, id)).for('update');
        if (!antes) throw new NotFoundException('Cadastro não encontrado');
        await validarConta(tx, d.contaCobrancaId);
        const [depois] = await tx
          .update(pessoas)
          .set({ ...campos, ...dadosOptin(d, antes.whatsappOptinEm), atualizadoEm: new Date() })
          .where(eq(pessoas.id, id))
          .returning();
        await this.auditoria.registrar(tx, u, 'ALTERAR', 'pessoa', id, antes, depois);
        return depois;
      });
    } catch (e) {
      if (ehDuplicado(e)) throw new ConflictException('Já existe um cadastro com este CPF/CNPJ');
      throw e;
    }
  }

  /** Cadastros nunca são apagados (histórico financeiro); são inativados. */
  inativar(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(pessoas).where(eq(pessoas.id, id));
      if (!antes) throw new NotFoundException('Cadastro não encontrado');
      const [depois] = await tx
        .update(pessoas)
        .set({ situacao: 'INATIVO', atualizadoEm: new Date() })
        .where(eq(pessoas.id, id))
        .returning();
      await this.auditoria.registrar(tx, u, 'INATIVAR', 'pessoa', id, antes, depois);
      return depois;
    });
  }
}
