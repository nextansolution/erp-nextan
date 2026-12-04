import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { AlterarItem, alterarItemSchema, CriarItem, criarItemSchema, FiltroItens, filtroItensSchema } from './itens.schemas';
import { ItensService } from './itens.service';

@Controller('itens')
export class ItensController {
  constructor(private readonly service: ItensService) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(filtroItensSchema)) f: FiltroItens) {
    return this.service.listar(u, f);
  }

  @Get(':id')
  obter(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.obter(u, id);
  }

  @Post()
  @Perfis('FINANCEIRO', 'OPERACIONAL')
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(criarItemSchema)) d: CriarItem) {
    return this.service.criar(u, d);
  }

  @Patch(':id')
  @Perfis('FINANCEIRO', 'OPERACIONAL')
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarItemSchema)) d: AlterarItem) {
    return this.service.alterar(u, id, d);
  }

  @Delete(':id')
  @Perfis('FINANCEIRO')
  inativar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.alterar(u, id, { ativo: false });
  }
}
