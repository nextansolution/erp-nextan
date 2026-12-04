import { Body, Controller, HttpCode, Injectable, Logger, Param, Post, Req } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { z } from 'zod';
import { Perfis, Publico, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { CobrancaService } from './cobranca.service';

/** Roda todo dia às 6h (Brasília), uma instância por vez (trava no Postgres). */
@Injectable()
export class RotinaDiaria {
  private readonly log = new Logger('RotinaDiaria');
  constructor(
    private readonly dbs: DbService,
    private readonly cobranca: CobrancaService,
  ) {}

  @Cron('0 6 * * *', { timeZone: 'America/Sao_Paulo', disabled: process.env.ROTINAS_DESLIGADAS === 'true' })
  async executarTodas() {
    const cliente = await this.dbs.pool.connect();
    try {
      const { rows } = await cliente.query('select pg_try_advisory_lock(hashtext($1)) as ok', ['rotina_diaria']);
      if (!rows[0].ok) return;
      for (const empresaId of await this.cobranca.empresasAtivas()) {
        try {
          this.log.log(`Empresa ${empresaId}: ${JSON.stringify(await this.cobranca.rotinaDiaria(empresaId))}`);
        } catch (e: any) {
          this.log.error(`Empresa ${empresaId}: ${e.message}`);
        }
      }
      await cliente.query('select pg_advisory_unlock(hashtext($1))', ['rotina_diaria']);
    } finally {
      cliente.release();
    }
  }
}

const rotinaSchema = z.object({ hoje: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

@Controller()
export class RotinasController {
  constructor(private readonly cobranca: CobrancaService) {}

  /** Roda a rotina da empresa agora (também aceita uma data, para simular). */
  @Post('rotinas/cobranca')
  @HttpCode(200)
  @Perfis('ADMIN')
  executar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(rotinaSchema)) d: z.infer<typeof rotinaSchema>) {
    return this.cobranca.rotinaDiaria(u.empresaId, d.hoje);
  }

  /** Avisos de pagamento enviados pelos bancos. O token na URL identifica a conta. */
  @Publico()
  @Post('webhooks/bancos/:empresaId/:contaId/:token')
  @HttpCode(200)
  webhook(@Param('empresaId') empresaId: string, @Param('contaId') contaId: string, @Param('token') token: string, @Body() corpo: any, @Req() req: any) {
    if (!/^[0-9a-f-]{36}$/.test(empresaId) || !/^[0-9a-f-]{36}$/.test(contaId)) return { ok: false };
    return this.cobranca.processarWebhook(empresaId, contaId, token, corpo, req.headers);
  }
}
