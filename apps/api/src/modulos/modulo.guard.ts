import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ModuloId, nomeModulo } from './catalogo';
import { ModulosService } from './modulos.service';

const MODULO = 'modulo_do_erp';
/** A rota pertence a um módulo: se a empresa não tem o módulo ligado, responde 403. */
export const Modulo = (id: ModuloId) => SetMetadata(MODULO, id);

/** Roda depois do AuthGuard (que põe o usuário na requisição). */
@Injectable()
export class ModuloGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly modulos: ModulosService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const id = this.reflector.getAllAndOverride<ModuloId | undefined>(MODULO, [ctx.getHandler(), ctx.getClass()]);
    if (!id) return true;
    const u = ctx.switchToHttp().getRequest().usuario;
    if (!u) return true; // rota pública (ex.: webhook): quem trata é a própria rota.
    if (!(await this.modulos.desligados(u.empresaId)).includes(id)) return true;
    throw new ForbiddenException(`O módulo ${nomeModulo(id)} não está ligado para a sua empresa. Fale com a NEXTAN para contratar.`);
  }
}
