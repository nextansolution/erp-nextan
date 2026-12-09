import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { NcmService } from './ncm.service';
import { regimeDa } from './perfis';
import { SugestaoFiscalService } from './sugestao.service';

const buscaSchema = z.object({ busca: z.string().trim().min(2, 'Digite ao menos 2 letras').max(100) });
const sugerirSchema = z.object({ descricao: z.string().trim().min(3, 'Escreva a descrição do item').max(300), tipo: z.enum(['PRODUTO', 'SERVICO']) });

@Controller('fiscal')
export class FiscalController {
  constructor(
    private readonly ncm: NcmService,
    private readonly sugestao: SugestaoFiscalService,
    private readonly dbs: DbService,
  ) {}

  /** Busca NCM pelo nome do produto ou pelo começo do código. */
  @Get('ncm')
  buscarNcm(@Query(new ZodPipe(buscaSchema)) q: z.infer<typeof buscaSchema>) {
    return this.ncm.buscar(q.busca);
  }

  /** Sugestão de NCM/CEST/cClassTrib com IA. Não grava nada. */
  @Post('sugerir')
  @Perfis('FINANCEIRO', 'OPERACIONAL')
  async sugerir(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(sugerirSchema)) d: z.infer<typeof sugerirSchema>) {
    const regime = await this.dbs.comEmpresa(u.empresaId, (tx) => regimeDa(tx));
    return this.sugestao.sugerir(u.empresaId, d.descricao, d.tipo, regime);
  }
}
