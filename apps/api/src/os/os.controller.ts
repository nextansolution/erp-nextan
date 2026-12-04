import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { AlterarOs, alterarOsSchema, CriarOs, criarOsSchema, Faturar, faturarSchema, FiltroOs, filtroOsSchema, mudarStatusSchema } from './os.schemas';
import { OsService } from './os.service';

@Controller('ordens-servico')
export class OsController {
  constructor(private readonly service: OsService) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(filtroOsSchema)) f: FiltroOs) {
    return this.service.listar(u, f);
  }

  @Get('tecnicos')
  tecnicos(@Usuario() u: UsuarioLogado) {
    return this.service.tecnicos(u);
  }

  @Get(':id')
  obter(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.obter(u, id);
  }

  @Post()
  @Perfis('OPERACIONAL', 'FINANCEIRO')
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(criarOsSchema)) d: CriarOs) {
    return this.service.criar(u, d);
  }

  @Patch(':id')
  @Perfis('OPERACIONAL', 'FINANCEIRO')
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarOsSchema)) d: AlterarOs) {
    return this.service.alterar(u, id, d);
  }

  @Post(':id/status')
  @HttpCode(200)
  @Perfis('OPERACIONAL', 'FINANCEIRO')
  status(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(mudarStatusSchema)) d: { status: any }) {
    return this.service.mudarStatus(u, id, d.status);
  }

  /** Gera as contas a receber da OS (só o financeiro). */
  @Post(':id/faturar')
  @Perfis('FINANCEIRO')
  faturar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(faturarSchema)) d: Faturar) {
    return this.service.faturar(u, id, d);
  }
}
