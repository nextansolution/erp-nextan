import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { AlterarUsuario, alterarUsuarioSchema, CriarUsuario, criarUsuarioSchema, UsuariosService } from './usuarios.service';

@Controller('usuarios')
@Perfis('ADMIN')
export class UsuariosController {
  constructor(private readonly service: UsuariosService) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado) {
    return this.service.listar(u);
  }

  @Post()
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(criarUsuarioSchema)) d: CriarUsuario) {
    return this.service.criar(u, d);
  }

  @Patch(':id')
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarUsuarioSchema)) d: AlterarUsuario) {
    return this.service.alterar(u, id, d);
  }
}
