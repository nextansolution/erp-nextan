import { BadGatewayException, BadRequestException, Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { cnpjValido, somenteDigitos } from '../common/documento';
import { config } from '../config';

/** Consultas públicas de CNPJ e CEP (BrasilAPI) para preencher cadastros. */
@Controller('consultas')
export class CnpjController {
  @Get('cnpj/:cnpj')
  async cnpj(@Param('cnpj') valor: string) {
    const cnpj = somenteDigitos(valor);
    if (!cnpjValido(cnpj)) throw new BadRequestException('CNPJ inválido');

    let r: Response;
    try {
      r = await fetch(`${config.brasilApiUrl}/cnpj/v1/${cnpj}`, { signal: AbortSignal.timeout(8000) });
    } catch {
      throw new BadGatewayException('Consulta de CNPJ indisponível no momento; preencha manualmente');
    }
    if (r.status === 404) throw new NotFoundException('CNPJ não encontrado na Receita');
    if (!r.ok) throw new BadGatewayException('Consulta de CNPJ indisponível no momento; preencha manualmente');
    const d: any = await r.json();

    return {
      tipoPessoa: 'PJ',
      documento: cnpj,
      nome: d.razao_social ?? null,
      nomeFantasia: d.nome_fantasia || null,
      email: d.email ? String(d.email).toLowerCase() : null,
      telefone: d.ddd_telefone_1 ? somenteDigitos(d.ddd_telefone_1) : null,
      cep: d.cep ? somenteDigitos(String(d.cep)) : null,
      logradouro: [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(' ') || null,
      numero: d.numero || null,
      complemento: d.complemento || null,
      bairro: d.bairro || null,
      cidade: d.municipio || null,
      uf: d.uf || null,
      codigoIbge: d.codigo_municipio_ibge ? String(d.codigo_municipio_ibge) : null,
      situacaoReceita: d.descricao_situacao_cadastral ?? null,
    };
  }

  @Get('cep/:cep')
  async cep(@Param('cep') valor: string) {
    const cep = somenteDigitos(valor);
    if (cep.length !== 8) throw new BadRequestException('CEP inválido');
    let r: Response;
    try {
      r = await fetch(`${config.brasilApiUrl}/cep/v2/${cep}`, { signal: AbortSignal.timeout(8000) });
    } catch {
      throw new BadGatewayException('Consulta de CEP indisponível no momento');
    }
    if (r.status === 404) throw new NotFoundException('CEP não encontrado');
    if (!r.ok) throw new BadGatewayException('Consulta de CEP indisponível no momento');
    const d: any = await r.json();
    return { cep, logradouro: d.street ?? null, bairro: d.neighborhood ?? null, cidade: d.city ?? null, uf: d.state ?? null };
  }
}
