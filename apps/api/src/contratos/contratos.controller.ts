import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { AlterarContrato, alterarContratoSchema, CriarContrato, criarContratoSchema, FiltroContratos, filtroContratosSchema } from './contratos.schemas';
import { ContratosService } from './contratos.service';

@Controller('contratos')
export class ContratosController {
  constructor(private readonly service: ContratosService) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(filtroContratosSchema)) f: FiltroContratos) {
    return this.service.listar(u, f);
  }

  @Get(':id')
  obter(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.obter(u, id);
  }

  @Post()
  @Perfis('FINANCEIRO')
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(criarContratoSchema)) d: CriarContrato) {
    return this.service.criar(u, d);
  }

  @Patch(':id')
  @Perfis('FINANCEIRO')
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarContratoSchema)) d: AlterarContrato) {
    return this.service.alterar(u, id, d);
  }
}
