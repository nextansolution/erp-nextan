import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { Agrupar, agruparSchema, AlterarOs, alterarOsSchema, anexoSchema, NovoAnexo, CriarOs, criarOsSchema, Faturar, faturarSchema, FiltroOs, filtroOsSchema, mudarStatusSchema } from './os.schemas';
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

  /** Monta (sem gravar) a OS nova que junta várias OS do mesmo cliente; grava-se pelo POST normal com agruparIds. */
  @Post('agrupar/previa')
  @HttpCode(200)
  @Perfis('OPERACIONAL', 'FINANCEIRO')
  previaAgrupamento(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(agruparSchema)) d: Agrupar) {
    return this.service.previaAgrupamento(u, d);
  }

  /** Desfaz o agrupamento: as originais voltam como estavam e a OS nova é cancelada. */
  @Post(':id/desagrupar')
  @HttpCode(200)
  @Perfis('OPERACIONAL', 'FINANCEIRO')
  desagrupar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.desagrupar(u, id);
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

  /** Desfaz o faturamento (só o financeiro). */
  @Post(':id/estornar')
  @HttpCode(200)
  @Perfis('FINANCEIRO')
  estornar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.estornar(u, id);
  }

  /** Tira a OS das listas (só o administrador; nada é apagado de verdade). */
  @Delete(':id')
  @Perfis()
  excluir(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.excluir(u, id);
  }

  /** Fotos da OS: quem pode alterar a OS pode anexar e remover; todos veem. */
  @Post(':id/anexos')
  @Perfis('OPERACIONAL', 'FINANCEIRO')
  anexar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(anexoSchema)) d: NovoAnexo) {
    return this.service.adicionarAnexo(u, id, d);
  }

  @Get(':id/anexos/:anexoId')
  async anexo(
    @Usuario() u: UsuarioLogado,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('anexoId', ParseUUIDPipe) anexoId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const a = await this.service.obterAnexo(u, id, anexoId);
    res.set({ 'Content-Type': a.tipoConteudo, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(a.conteudo);
  }

  @Delete(':id/anexos/:anexoId')
  @Perfis('OPERACIONAL', 'FINANCEIRO')
  removerAnexo(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Param('anexoId', ParseUUIDPipe) anexoId: string) {
    return this.service.removerAnexo(u, id, anexoId);
  }
}
