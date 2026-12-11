import { Body, Controller, Get, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { z } from 'zod';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { IDS_MODULOS, ModuloId } from './catalogo';
import { ModulosService } from './modulos.service';

const alterarSchema = z.object({
  modulo: z.enum(IDS_MODULOS as [ModuloId, ...ModuloId[]], 'Módulo inválido'),
  ligado: z.boolean('Informe se o módulo fica ligado'),
});

/** Módulos contratados pela empresa e, para a NEXTAN, os módulos de cada empresa cliente. */
@Controller('modulos')
export class ModulosController {
  constructor(private readonly service: ModulosService) {}

  @Get()
  daEmpresa(@Usuario() u: UsuarioLogado) {
    return this.service.daEmpresa(u);
  }

  @Get('plataforma/empresas')
  @Perfis('ADMIN')
  empresas(@Usuario() u: UsuarioLogado) {
    return this.service.empresasPlataforma(u);
  }

  @Patch('plataforma/empresas/:id')
  @Perfis('ADMIN')
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarSchema)) d: z.infer<typeof alterarSchema>) {
    return this.service.alterar(u, id, d.modulo, d.ligado);
  }
}
