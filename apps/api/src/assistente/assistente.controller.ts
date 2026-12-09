import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { AssistenteService, Conversa, conversaSchema } from './assistente.service';

/**
 * Assistente do ERP (Claude). Só consulta dados e propõe ações; quem grava é o
 * usuário, confirmando na tela pela rota normal, com o perfil dele.
 */
@Controller('assistente')
export class AssistenteController {
  constructor(private readonly service: AssistenteService) {}

  @Get('status')
  status(@Usuario() u: UsuarioLogado) {
    return this.service.situacao(u.empresaId);
  }

  @Post('conversar')
  @HttpCode(200)
  conversar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(conversaSchema)) c: Conversa) {
    return this.service.conversar(u, c);
  }
}
