import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Perfil } from '../db/schema';

export interface UsuarioLogado {
  id: string;
  empresaId: string;
  perfil: Perfil;
  nome: string;
}

const PUBLICO = 'rota_publica';
const PERFIS = 'perfis_permitidos';

/** Rota acessível sem login. */
export const Publico = () => SetMetadata(PUBLICO, true);
/** Restringe a rota a alguns perfis. ADMIN sempre pode. */
export const Perfis = (...perfis: Perfil[]) => SetMetadata(PERFIS, perfis);
/** Injeta o usuário logado no parâmetro do controller. */
export const Usuario = createParamDecorator((_: unknown, ctx: ExecutionContext): UsuarioLogado => {
  return ctx.switchToHttp().getRequest().usuario;
});

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const alvo = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLICO, alvo)) return true;

    const req = ctx.switchToHttp().getRequest();
    const [tipo, token] = (req.headers.authorization ?? '').split(' ');
    if (tipo !== 'Bearer' || !token) throw new UnauthorizedException('Faça login para continuar');
    try {
      const p = await this.jwt.verifyAsync(token);
      req.usuario = { id: p.sub, empresaId: p.empresaId, perfil: p.perfil, nome: p.nome } satisfies UsuarioLogado;
    } catch {
      throw new UnauthorizedException('Sessão expirada, faça login novamente');
    }

    const perfis = this.reflector.getAllAndOverride<Perfil[] | undefined>(PERFIS, alvo);
    if (perfis && req.usuario.perfil !== 'ADMIN' && !perfis.includes(req.usuario.perfil)) {
      throw new ForbiddenException('Seu perfil não tem acesso a esta função');
    }
    return true;
  }
}
