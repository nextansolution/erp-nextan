import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, eq, ilike, or, SQL } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { DbService } from '../db/db.service';
import { itens } from '../db/schema';
import type { AlterarItem, CriarItem, FiltroItens } from './itens.schemas';

const ehDuplicado = (e: any) => e?.cause?.code === '23505' || e?.code === '23505';

/** Produtos e serviços. */
@Injectable()
export class ItensService {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  listar(u: UsuarioLogado, f: FiltroItens) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const conds: SQL[] = [];
      if (f.tipo) conds.push(eq(itens.tipo, f.tipo));
      if (!f.incluirInativos) conds.push(eq(itens.ativo, true));
      if (f.busca) conds.push(or(ilike(itens.descricao, `%${f.busca}%`), ilike(itens.codigo, `%${f.busca}%`))!);
      const where = conds.length ? and(...conds) : undefined;
      const [{ total }] = await tx.select({ total: count() }).from(itens).where(where);
      const dados = await tx
        .select()
        .from(itens)
        .where(where)
        .orderBy(asc(itens.descricao))
        .limit(f.porPagina)
        .offset((f.pagina - 1) * f.porPagina);
      return { dados, total, pagina: f.pagina, porPagina: f.porPagina };
    });
  }

  obter(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [i] = await tx.select().from(itens).where(eq(itens.id, id));
      if (!i) throw new NotFoundException('Item não encontrado');
      return i;
    });
  }

  async criar(u: UsuarioLogado, d: CriarItem) {
    try {
      return await this.dbs.comEmpresa(u.empresaId, async (tx) => {
        const [i] = await tx
          .insert(itens)
          .values({ ...d, empresaId: u.empresaId })
          .returning();
        await this.auditoria.registrar(tx, u, 'CRIAR', 'item', i.id, null, i);
        return i;
      });
    } catch (e) {
      if (ehDuplicado(e)) throw new ConflictException('Já existe um item com este código');
      throw e;
    }
  }

  async alterar(u: UsuarioLogado, id: string, d: AlterarItem) {
    try {
      return await this.dbs.comEmpresa(u.empresaId, async (tx) => {
        const [antes] = await tx.select().from(itens).where(eq(itens.id, id)).for('update');
        if (!antes) throw new NotFoundException('Item não encontrado');
        const [depois] = await tx
          .update(itens)
          .set({ ...d, atualizadoEm: new Date() })
          .where(eq(itens.id, id))
          .returning();
        await this.auditoria.registrar(tx, u, d.ativo === false ? 'INATIVAR' : 'ALTERAR', 'item', id, antes, depois);
        return depois;
      });
    } catch (e) {
      if (ehDuplicado(e)) throw new ConflictException('Já existe um item com este código');
      throw e;
    }
  }
}
