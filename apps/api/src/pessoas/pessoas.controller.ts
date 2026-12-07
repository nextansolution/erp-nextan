import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import {
  AlterarPessoa,
  alterarPessoaSchema,
  CriarPessoa,
  criarPessoaSchema,
  FiltroPessoas,
  filtroPessoasSchema,
} from './pessoas.schemas';
import { PessoasService } from './pessoas.service';

/** Clientes e fornecedores. */
@Controller('pessoas')
export class PessoasController {
  constructor(private readonly service: PessoasService) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(filtroPessoasSchema)) f: FiltroPessoas) {
    return this.service.listar(u, f);
  }

  @Get(':id/resumo')
  resumo(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.resumo(u, id);
  }

  @Get(':id')
  obter(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.obter(u, id);
  }

  @Post()
  @Perfis('FINANCEIRO', 'OPERACIONAL')
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(criarPessoaSchema)) d: CriarPessoa) {
    return this.service.criar(u, d);
  }

  @Patch(':id')
  @Perfis('FINANCEIRO', 'OPERACIONAL')
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarPessoaSchema)) d: AlterarPessoa) {
    return this.service.alterar(u, id, d);
  }

  @Delete(':id')
  @Perfis('FINANCEIRO')
  inativar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.inativar(u, id);
  }
}
