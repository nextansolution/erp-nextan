import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { AlterarContrato, alterarContratoSchema, CriarContrato, criarContratoSchema, FiltroContratos, filtroContratosSchema } from './contratos.schemas';
import { ContratosService } from './contratos.service';
import { ReajusteService } from './reajuste.service';
import { z } from 'zod';
import { decimal } from './contratos.schemas';
import { Modulo } from '../modulos/modulo.guard';

const reajustarSchema = z.object({
  /** Percentual digitado (opcional). Sem ele, usa o índice do contrato. */
  percentual: decimal(4).refine((v) => Number(v) >= 0 && Number(v) <= 100, 'Informe um percentual entre 0 e 100').optional(),
});

@Modulo('contratos')
@Controller('contratos')
export class ContratosController {
  constructor(
    private readonly service: ContratosService,
    private readonly reajuste: ReajusteService,
  ) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(filtroContratosSchema)) f: FiltroContratos) {
    return this.service.listar(u, f);
  }

  @Get(':id')
  obter(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.obter(u, id);
  }

  @Post()
  @Perfis('FINANCEIRO')
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(criarContratoSchema)) d: CriarContrato) {
    return this.service.criar(u, d);
  }

  @Patch(':id')
  @Perfis('FINANCEIRO')
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarContratoSchema)) d: AlterarContrato) {
    return this.service.alterar(u, id, d);
  }

  /** Prévia do próximo reajuste e histórico dos anteriores. */
  @Get(':id/reajuste')
  consultarReajuste(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.reajuste.consultar(u.empresaId, id);
  }

  /** Aplica agora o reajuste do aniversário (pelo índice ou por um percentual digitado). */
  @Post(':id/reajustar')
  @Perfis('FINANCEIRO')
  reajustar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reajustarSchema)) d: z.infer<typeof reajustarSchema>) {
    return this.reajuste.aplicar({ id: u.id, empresaId: u.empresaId }, id, d);
  }
}
