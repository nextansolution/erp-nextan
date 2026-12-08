import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { asc, desc, eq } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { meiosPagamento } from '../db/schema';
import { AlterarMeio, alterarMeioSchema, CriarMeio, criarMeioSchema } from './pagamento';

/** Meios de pagamento da empresa (Configurações > Financeiro). Só o administrador mexe; nada é apagado, só inativado. */
@Controller('meios-pagamento')
export class MeiosPagamentoController {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado) {
    return this.dbs.comEmpresa(u.empresaId, (tx) => tx.select().from(meiosPagamento).orderBy(desc(meiosPagamento.ativo), asc(meiosPagamento.nome)));
  }

  @Post()
  @Perfis()
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(criarMeioSchema)) d: CriarMeio) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [m] = await tx
        .insert(meiosPagamento)
        .values({ ...d, empresaId: u.empresaId })
        .returning();
      await this.auditoria.registrar(tx, u, 'CRIAR', 'meio_pagamento', m.id, null, m);
      return m;
    });
  }

  @Patch(':id')
  @Perfis()
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarMeioSchema)) d: AlterarMeio) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(meiosPagamento).where(eq(meiosPagamento.id, id)).for('update');
      if (!antes) throw new NotFoundException('Meio de pagamento não encontrado');
      const [depois] = await tx
        .update(meiosPagamento)
        .set({ ...d, atualizadoEm: new Date() })
        .where(eq(meiosPagamento.id, id))
        .returning();
      await this.auditoria.registrar(tx, u, d.ativo === false ? 'INATIVAR' : 'ALTERAR', 'meio_pagamento', id, antes, depois);
      return depois;
    });
  }
}
