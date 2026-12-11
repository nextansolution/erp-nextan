import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { Modulo } from '../modulos/modulo.guard';
import { CompromissoEntrada, compromissoSchema, FiltroAgenda, filtroAgendaSchema, Remarcar, remarcarSchema } from './agenda.schemas';
import { AgendaService } from './agenda.service';

const ESCRITA = ['FINANCEIRO', 'OPERACIONAL'] as const;

/** Agenda da empresa: reuniões, visitas e compromissos, com aviso no WhatsApp do responsável. */
@Modulo('agenda')
@Controller('agenda')
export class AgendaController {
  constructor(private readonly agenda: AgendaService) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(filtroAgendaSchema)) f: FiltroAgenda) {
    return this.agenda.listar(u, f);
  }

  @Get('responsaveis')
  responsaveis(@Usuario() u: UsuarioLogado) {
    return this.agenda.responsaveis(u.empresaId);
  }

  @Get(':id')
  obter(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.agenda.obter(u, id);
  }

  @Post()
  @Perfis(...ESCRITA)
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(compromissoSchema)) d: CompromissoEntrada) {
    return this.agenda.criar(u, d);
  }

  @Put(':id')
  @Perfis(...ESCRITA)
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(compromissoSchema)) d: CompromissoEntrada) {
    return this.agenda.alterar(u, id, d);
  }

  @Post(':id/remarcar')
  @HttpCode(200)
  @Perfis(...ESCRITA)
  remarcar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(remarcarSchema)) d: Remarcar) {
    return this.agenda.remarcar(u, id, d);
  }

  @Post(':id/concluir')
  @HttpCode(200)
  @Perfis(...ESCRITA)
  concluir(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.agenda.mudarStatus(u, id, 'CONCLUIDO');
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  @Perfis(...ESCRITA)
  cancelar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.agenda.mudarStatus(u, id, 'CANCELADO');
  }
}
