import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Publico, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { AuthService } from './auth.service';
import { CadastroEmpresa, cadastroEmpresaSchema, Login, loginSchema } from './auth.schemas';

@Controller('auth')
export class AuthController {
  constructor(private readonly service: AuthService) {}

  @Publico()
  @Post('cadastro')
  cadastrar(@Body(new ZodPipe(cadastroEmpresaSchema)) d: CadastroEmpresa) {
    return this.service.cadastrarEmpresa(d);
  }

  @Publico()
  @Post('login')
  @HttpCode(200)
  login(@Body(new ZodPipe(loginSchema)) d: Login) {
    return this.service.login(d);
  }

  @Get('eu')
  eu(@Usuario() u: UsuarioLogado) {
    return u;
  }
}
