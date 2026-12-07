import { Controller, Get, Query } from '@nestjs/common';
import { Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { agrupadoSchema, FiltroAgrupado, FiltroFluxo, fluxoSchema, resumoSchema } from './relatorios.schemas';
import { RelatoriosService } from './relatorios.service';

/** Relatórios são só leitura: qualquer perfil da empresa pode ver. */
@Controller('relatorios')
export class RelatoriosController {
  constructor(private readonly service: RelatoriosService) {}

  @Get('resumo')
  resumo(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(resumoSchema)) f: { mes?: string }) {
    return this.service.resumo(u, f.mes);
  }

  @Get('fluxo-caixa')
  fluxo(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(fluxoSchema)) f: FiltroFluxo) {
    return this.service.fluxo(u, f);
  }

  @Get('inadimplencia')
  inadimplencia(@Usuario() u: UsuarioLogado) {
    return this.service.inadimplencia(u);
  }

  @Get('agrupado')
  agrupado(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(agrupadoSchema)) f: FiltroAgrupado) {
    return this.service.agrupado(u, f);
  }
}
