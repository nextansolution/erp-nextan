import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { Agrupar, agruparSchema, AlterarOs, alterarOsSchema, anexoSchema, NovoAnexo, CriarOs, criarOsSchema, Faturar, faturarSchema, FiltroOs, filtroOsSchema, mudarStatusSchema } from './os.schemas';
import { OsEmailService } from './os-email.service';
import { OsService } from './os.service';
import { DadosEstorno, EstornoService, estornoSchema } from '../financeiro/estorno';
import { z } from 'zod';
import { Modulo } from '../modulos/modulo.guard';

const emailOsSchema = z.object({
  para: z.string().trim().min(3, 'Informe o e-mail do cliente').max(600),
  assunto: z.string().trim().min(2, 'Informe o assunto').max(200),
  mensagem: z.string().trim().min(1, 'Escreva a mensagem').max(10_000),
  /** O que vai junto: `os`, `boleto:<id>`, `nfse:<id>`, `foto:<id>` (ver GET :id/email). Ausente = só o PDF da OS. */
  documentos: z.array(z.string().max(60)).max(50, 'Documentos demais').optional(),
});

@Modulo('os')
@Controller('ordens-servico')
export class OsController {
  constructor(
    private readonly service: OsService,
    private readonly emailOs: OsEmailService,
    private readonly estorno: EstornoService,
  ) {}

  /** PDF da OS (o mesmo que vai anexado no e-mail). */
  @Get(':id/pdf')
  async pdf(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response) {
    const p = await this.emailOs.pdf(u, id);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${p.nome}"`, 'Cache-Control': 'no-store' });
    return new StreamableFile(p.conteudo);
  }

  /** Rascunho do e-mail da OS: nada sai sem o usuário revisar e clicar em Enviar. */
  @Get(':id/email')
  rascunhoEmail(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.emailOs.rascunho(u, id);
  }

  @Post(':id/email')
  @HttpCode(200)
  @Perfis('OPERACIONAL', 'FINANCEIRO')
  enviarEmail(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(emailOsSchema)) d: z.infer<typeof emailOsSchema>) {
    return this.emailOs.enviar(u, id, d);
  }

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

  /** O que o estorno vai desfazer (contas, recebimentos, NFS-e), para confirmar na tela. */
  @Get(':id/estorno')
  previaEstorno(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.estorno.previa(u, { tipo: 'OS', id });
  }

  /** Desfaz o faturamento: contas a receber, boletos, NFS-e, e a OS volta para concluída (só o financeiro). */
  @Post(':id/estornar')
  @HttpCode(200)
  @Perfis('FINANCEIRO')
  async estornar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(estornoSchema)) d: DadosEstorno) {
    const estorno = await this.estorno.estornar(u, { tipo: 'OS', id }, d);
    return { ...(await this.service.obter(u, id)), estorno };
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
