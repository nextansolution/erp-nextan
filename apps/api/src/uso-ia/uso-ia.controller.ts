import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { UsoIaService } from './uso-ia.service';

const mesSchema = z.object({ mes: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês no formato AAAA-MM').optional() });
const franquiaSchema = z.object({
  iaFranquiaMensal: z.number('Informe a franquia').int('Franquia em número inteiro de mensagens').min(0, 'A franquia não pode ser negativa').max(1_000_000).nullable(),
});
const pacoteSchema = z.object({
  mensagens: z
    .number('Informe quantas mensagens')
    .int('Número inteiro de mensagens')
    .min(-1_000_000)
    .max(1_000_000)
    .refine((n) => n !== 0, 'Informe quantas mensagens'),
});

/** Uso de IA da empresa (franquia, consumo) e, para a NEXTAN, o plano de IA de cada empresa cliente. */
@Controller('uso-ia')
export class UsoIaController {
  constructor(private readonly service: UsoIaService) {}

  /** Quanto da franquia já foi usado: qualquer usuário vê (aparece no assistente). */
  @Get('situacao')
  situacao(@Usuario() u: UsuarioLogado) {
    return this.service.situacao(u.empresaId);
  }

  @Get()
  @Perfis('FINANCEIRO')
  painel(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(mesSchema)) q: z.infer<typeof mesSchema>) {
    return this.service.painel(u, q.mes);
  }

  @Get('plataforma/empresas')
  @Perfis('ADMIN')
  empresas(@Usuario() u: UsuarioLogado) {
    return this.service.empresasPlataforma(u);
  }

  @Patch('plataforma/empresas/:id')
  @Perfis('ADMIN')
  franquia(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(franquiaSchema)) d: z.infer<typeof franquiaSchema>) {
    return this.service.definirFranquia(u, id, d.iaFranquiaMensal);
  }

  @Post('plataforma/empresas/:id/pacote')
  @Perfis('ADMIN')
  pacote(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(pacoteSchema)) d: z.infer<typeof pacoteSchema>) {
    return this.service.lancarPacote(u, id, d.mensagens);
  }
}
