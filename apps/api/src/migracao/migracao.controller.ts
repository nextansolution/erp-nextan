import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { CAMPOS, NOMES_TIPOS, SISTEMAS, TIPOS_MIGRACAO } from './campos';
import { MigracaoService } from './migracao.service';

const analisarSchema = z.object({
  arquivo: z.string().trim().min(1, 'Informe o nome do arquivo').max(200),
  /** O arquivo em base64 (até ~25 MB). */
  conteudo: z.string().min(1, 'Envie o arquivo').max(34_000_000, 'Arquivo grande demais (máximo 25 MB)'),
  sistema: z.string().trim().max(40).nullable().optional(),
  tipo: z.enum(TIPOS_MIGRACAO).nullable().optional(),
});
const ajustarSchema = z.object({
  tipo: z.enum(TIPOS_MIGRACAO).optional(),
  mapeamento: z.array(z.string().max(40).nullable()).max(500).optional(),
  tipoItem: z.enum(['PRODUTO', 'SERVICO']).optional(),
  /** Linhas da prévia para deixar de fora / pôr de volta (chave "etapa|arquivo|linha"). */
  excluir: z.array(z.string().max(300)).max(20_000).optional(),
  incluir: z.array(z.string().max(300)).max(20_000).optional(),
  completar: z.boolean().optional(),
});
const opcoesSchema = z.object({ completar: z.coerce.boolean().optional() });
const consultaSchema = z.object({ completar: z.enum(['true', 'false']).optional().transform((v) => v === 'true') });

/**
 * Configurações > Importar dados: traz cadastros, contratos, OS, pedidos e o financeiro
 * de outro sistema (backup do VHSYS ou planilha de qualquer sistema). Só o administrador.
 * Faz parte do núcleo (sempre ligado): serve para começar a usar o ERP.
 */
@Controller('migracao')
export class MigracaoController {
  constructor(private readonly service: MigracaoService) {}

  @Get('campos')
  @Perfis()
  campos() {
    return { tipos: TIPOS_MIGRACAO.map((id) => ({ id, nome: NOMES_TIPOS[id], campos: CAMPOS[id].map(({ nomes, ...c }) => c) })), sistemas: SISTEMAS };
  }

  @Get()
  @Perfis()
  historico(@Usuario() u: UsuarioLogado) {
    return this.service.historico(u);
  }

  @Post()
  @Perfis()
  analisar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(analisarSchema)) d: z.infer<typeof analisarSchema>) {
    return this.service.analisar(u, d);
  }

  @Get(':id')
  @Perfis()
  detalhar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(consultaSchema)) q: z.infer<typeof consultaSchema>) {
    return this.service.detalhar(u, id, { completar: q.completar });
  }

  /** A prévia em Excel, uma aba por etapa, para conferir com calma. */
  @Get(':id/planilha')
  @Perfis()
  async planilha(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(consultaSchema)) q: z.infer<typeof consultaSchema>, @Res({ passthrough: true }) res: Response) {
    const p = await this.service.planilhaConferencia(u, id, { completar: q.completar });
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${p.nome}"`, 'Cache-Control': 'no-store' });
    return new StreamableFile(p.conteudo);
  }

  @Patch(':id')
  @Perfis()
  ajustar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(ajustarSchema)) d: z.infer<typeof ajustarSchema>) {
    const { completar, ...resto } = d;
    return this.service.ajustar(u, id, resto, { completar });
  }

  @Post(':id/importar')
  @Perfis()
  importar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(opcoesSchema)) d: z.infer<typeof opcoesSchema>) {
    return this.service.importar(u, id, d);
  }

  @Post(':id/desfazer')
  @Perfis()
  desfazer(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.desfazer(u, id);
  }

  @Post(':id/descartar')
  @Perfis()
  descartar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.descartar(u, id);
  }
}
