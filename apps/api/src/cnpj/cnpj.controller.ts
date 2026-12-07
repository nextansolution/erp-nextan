import { BadGatewayException, BadRequestException, Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { cnpjValido, somenteDigitos } from '../common/documento';
import { consultarCep, consultarCnpj } from './consultas';

/** Consultas públicas de CNPJ e CEP para preencher cadastros (várias fontes, uma de reserva da outra). */
@Controller('consultas')
export class CnpjController {
  @Get('cnpj/:cnpj')
  async cnpj(@Param('cnpj') valor: string) {
    const cnpj = somenteDigitos(valor);
    if (!cnpjValido(cnpj)) throw new BadRequestException('CNPJ inválido');
    const r = await consultarCnpj(cnpj);
    if (r.tipo === 'nao_encontrado') throw new NotFoundException('CNPJ não encontrado na Receita');
    if (r.tipo === 'indisponivel') throw new BadGatewayException('Consulta de CNPJ indisponível no momento; preencha manualmente');
    return r.dados;
  }

  @Get('cep/:cep')
  async cep(@Param('cep') valor: string) {
    const cep = somenteDigitos(valor);
    if (cep.length !== 8) throw new BadRequestException('CEP inválido');
    const r = await consultarCep(cep);
    if (r.tipo === 'nao_encontrado') throw new NotFoundException('CEP não encontrado');
    if (r.tipo === 'indisponivel') throw new BadGatewayException('Consulta de CEP indisponível no momento');
    return r.dados;
  }
}
