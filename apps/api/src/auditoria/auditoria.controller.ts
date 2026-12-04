import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { AuditoriaService } from './auditoria.service';

const filtroSchema = z.object({
  entidade: z.string().optional(),
  entidadeId: z.string().optional(),
  limite: z.coerce.number().int().min(1).max(500).default(100),
});

@Controller('auditoria')
export class AuditoriaController {
  constructor(private readonly service: AuditoriaService) {}

  @Get()
  @Perfis('ADMIN')
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(filtroSchema)) q: z.infer<typeof filtroSchema>) {
    return this.service.listar(u, q);
  }
}
