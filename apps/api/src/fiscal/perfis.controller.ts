import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { perfisFiscais } from '../db/schema';
import { alterarPerfilSchema, comCstIbsCbs, conferirIcmsComRegime, criarPerfilSchema, garantirPerfis, regimeDa, tirarPadrao } from './perfis';
import { ALIQUOTAS_TESTE_2026, CCLASSTRIB_COMUNS, CSOSN, CST_IBS_CBS, CST_ICMS, CST_IPI, CST_PIS_COFINS, ORIGENS, REGIMES } from './tabelas';

/** Perfis fiscais: a tributação reaproveitada pelos produtos e serviços. */
@Controller('perfis-fiscais')
export class PerfisFiscaisController {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Opções das listas da tela (códigos oficiais com descrição simples). */
  @Get('tabelas')
  tabelas() {
    return { regimes: REGIMES, origens: ORIGENS, csosn: CSOSN, cstIcms: CST_ICMS, cstPisCofins: CST_PIS_COFINS, cstIpi: CST_IPI, cClassTribComuns: CCLASSTRIB_COMUNS, cstIbsCbs: CST_IBS_CBS, aliquotasTeste2026: ALIQUOTAS_TESTE_2026 };
  }

  @Get()
  listar(@Usuario() u: UsuarioLogado) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      await garantirPerfis(tx, u, this.auditoria);
      return {
        regime: await regimeDa(tx),
        perfis: await tx.select().from(perfisFiscais).orderBy(asc(perfisFiscais.tipo), asc(perfisFiscais.nome)),
      };
    });
  }

  @Post()
  @Perfis('FINANCEIRO')
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(criarPerfilSchema)) d: z.infer<typeof criarPerfilSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const erro = conferirIcmsComRegime(await regimeDa(tx), d.icmsCst);
      if (erro) throw new BadRequestException(erro);
      if (d.padrao) await tirarPadrao(tx, d.tipo);
      const [p] = await tx
        .insert(perfisFiscais)
        .values({ ...(comCstIbsCbs(d) as any), empresaId: u.empresaId })
        .returning();
      await this.auditoria.registrar(tx, u, 'CRIAR', 'perfil_fiscal', p.id, null, p);
      return p;
    });
  }

  @Patch(':id')
  @Perfis('FINANCEIRO')
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarPerfilSchema)) d: z.infer<typeof alterarPerfilSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(perfisFiscais).where(eq(perfisFiscais.id, id)).for('update');
      if (!antes) throw new NotFoundException('Perfil fiscal não encontrado');
      const erro = conferirIcmsComRegime(await regimeDa(tx), d.icmsCst);
      if (erro) throw new BadRequestException(erro);
      if (d.padrao) await tirarPadrao(tx, d.tipo ?? (antes.tipo as any), id);
      const [depois] = await tx
        .update(perfisFiscais)
        .set({ ...(comCstIbsCbs(d) as any), atualizadoEm: new Date() })
        .where(eq(perfisFiscais.id, id))
        .returning();
      await this.auditoria.registrar(tx, u, d.ativo === false ? 'INATIVAR' : 'ALTERAR', 'perfil_fiscal', id, antes, depois);
      return depois;
    });
  }
}
