import { Body, Controller, Get, Header, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { dadosDanfse } from './danfse';
import { NfseService } from './nfse.service';

const opcional = <T extends z.ZodType>(s: T) => z.union([s, z.literal('').transform(() => null), z.null()]).optional();
const numeroTexto = (max: number, msg: string) =>
  z
    .union([z.number(), z.string()])
    .transform((v) => String(v).replace(',', '.'))
    .refine((v) => /^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= max, msg);

const configSchema = z.object({
  ambiente: z.enum(['homologacao', 'producao']).optional(),
  /** Só entrada: o .pfx em base64 e a senha. null tira o certificado. */
  certificado: z.union([z.object({ pfx: z.string().min(100, 'Arquivo do certificado inválido'), senha: z.string().min(1, 'Informe a senha do certificado') }), z.null()]).optional(),
  inscricaoMunicipal: opcional(z.string().trim().max(15, 'Até 15 caracteres')),
  codigoMunicipio: opcional(z.string().regex(/^\d{7}$/, 'Código IBGE do município com 7 números')),
  cidade: opcional(z.string().trim().max(100)),
  uf: opcional(z.string().trim().length(2)),
  opcaoSimples: z.enum(['1', '2', '3']).optional(),
  regimeApuracaoSimples: opcional(z.enum(['1', '2', '3'])),
  regimeEspecial: z.enum(['0', '1', '2', '3', '4', '5', '6', '9']).optional(),
  codigoTributacao: opcional(
    z
      .string()
      .transform((v) => v.replace(/\D/g, ''))
      .refine((v) => v.length === 6, 'O código de tributação nacional tem 6 números (ex.: 01.07.01)'),
  ),
  codigoNbs: opcional(
    z
      .string()
      .transform((v) => v.replace(/\D/g, ''))
      .refine((v) => v.length === 9, 'O código NBS tem 9 números'),
  ),
  aliquotaIss: opcional(numeroTexto(5, 'Alíquota do ISS entre 0 e 5%')),
  percentualTributosSimples: opcional(numeroTexto(99, 'Percentual inválido')),
  issRetido: z.boolean().optional(),
  serie: z.string().regex(/^\d{1,5}$/, 'Série com até 5 números').optional(),
});

const listaSchema = z.object({
  busca: z.string().optional(),
  /** Uma ou mais situações separadas por vírgula (ex.: EMITIDA,PENDENTE). */
  status: z
    .string()
    .regex(/^(PENDENTE|EMITIDA|ERRO|CANCELADA)(,(PENDENTE|EMITIDA|ERRO|CANCELADA))*$/, 'Situação inválida')
    .optional(),
  lancamentoId: z.string().uuid().optional(),
  pagina: z.coerce.number().int().min(1).optional(),
  porPagina: z.coerce.number().int().min(1).max(200).optional(),
});

const valorSchema = z
  .union([z.number(), z.string()])
  .transform((v) => {
    const t = String(v).trim();
    // "1.234,56" (jeito brasileiro) ou "1234.56".
    return t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t;
  })
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v) && Number(v) > 0, 'Valor inválido');
const descricaoSchema = z.string().trim().min(3, 'Descreva o serviço').max(2000);
const codigoSchema = opcional(
  z
    .string()
    .transform((v) => v.replace(/\D/g, ''))
    .refine((v) => v.length === 6, 'O código de tributação nacional tem 6 números (ex.: 01.07.01)'),
);

const avulsaSchema = z.object({
  pessoaId: z.string().uuid('Escolha o cliente'),
  itemId: z.string().uuid().nullable().optional(),
  descricao: descricaoSchema,
  valor: valorSchema,
  codigoTributacao: codigoSchema,
});

/** Nota da OS: vazio = dados da OS; da tela de emissão, os campos revisados. */
const osSchema = z.object({ descricao: descricaoSchema.optional(), valor: valorSchema.optional(), codigoTributacao: codigoSchema });

const emailSchema = z.object({ para: z.array(z.string().email('E-mail inválido')).max(10).optional() });

const cancelarSchema = z.object({
  codigoMotivo: z.enum(['1', '2', '9']).default('9'),
  motivo: z.string().trim().min(15, 'Explique o motivo com pelo menos 15 letras').max(255),
});

/** NFS-e no padrão nacional (nfse.gov.br). */
@Controller('nfse')
export class NfseController {
  constructor(private readonly nfse: NfseService) {}

  @Get('config')
  config(@Usuario() u: UsuarioLogado) {
    return this.nfse.obterConfig(u.empresaId);
  }

  @Put('config')
  @Perfis('ADMIN')
  salvar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(configSchema)) d: z.infer<typeof configSchema>) {
    return this.nfse.salvarConfig(u, d as any);
  }

  @Post('config/testar')
  @HttpCode(200)
  @Perfis('ADMIN')
  testar(@Usuario() u: UsuarioLogado) {
    return this.nfse.testar(u.empresaId);
  }

  @Get('notas')
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(listaSchema)) f: z.infer<typeof listaSchema>) {
    return this.nfse.listar(u.empresaId, f);
  }

  @Get('notas/:id')
  async obter(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    const { xmlDps, xmlNfse, ...n } = await this.nfse.obter(u.empresaId, id);
    return { ...n, temXml: !!xmlNfse };
  }

  /** Dados para imprimir o DANFSe (o governo não gera mais o PDF). */
  @Get('notas/:id/danfse')
  async danfse(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    const n = await this.nfse.obter(u.empresaId, id);
    if (!n.xmlNfse) throw new NotFoundException('Esta nota ainda não foi autorizada pelo governo: não há o que imprimir');
    return { id: n.id, status: n.status, documento: n.documento, canceladaEm: n.canceladaEm, ...dadosDanfse(n.xmlNfse) };
  }

  /** XML da NFS-e autorizada (para guardar ou mandar ao contador). */
  @Get('notas/:id/xml')
  @Header('Content-Type', 'application/xml; charset=utf-8')
  async xml(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    const n = await this.nfse.obter(u.empresaId, id);
    if (!n.xmlNfse) throw new NotFoundException('Esta nota ainda não tem o XML do governo');
    return n.xmlNfse;
  }

  /** Emite a NFS-e de uma conta a receber. */
  @Post('lancamentos/:lancamentoId')
  @Perfis('ADMIN', 'FINANCEIRO')
  emitir(@Usuario() u: UsuarioLogado, @Param('lancamentoId', ParseUUIDPipe) id: string) {
    return this.nfse.emitir(u, id);
  }

  /** Nota avulsa, sem conta a receber. */
  @Post('notas')
  @Perfis('ADMIN', 'FINANCEIRO')
  avulsa(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(avulsaSchema)) d: z.infer<typeof avulsaSchema>) {
    return this.nfse.emitirAvulsa(u, d);
  }

  /** Dados que a nota da OS vai levar (para conferir ou preencher a tela de emissão). */
  @Get('os/:osId')
  dadosDaOs(@Usuario() u: UsuarioLogado, @Param('osId', ParseUUIDPipe) id: string) {
    return this.nfse.dadosDaOs(u.empresaId, id);
  }

  /** Emite a NFS-e dos serviços de uma OS. */
  @Post('os/:osId')
  @Perfis('ADMIN', 'FINANCEIRO')
  emitirDaOs(@Usuario() u: UsuarioLogado, @Param('osId', ParseUUIDPipe) id: string, @Body(new ZodPipe(osSchema)) d: z.infer<typeof osSchema>) {
    return this.nfse.emitirDaOs(u, id, d);
  }

  /** Manda a nota autorizada para o cliente por e-mail (XML anexado). */
  @Post('notas/:id/email')
  @HttpCode(200)
  @Perfis('ADMIN', 'FINANCEIRO')
  enviarEmail(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(emailSchema)) d: z.infer<typeof emailSchema>) {
    return this.nfse.enviarEmail(u, id, d);
  }

  /** Nota sem resposta do governo: confere lá e conclui. */
  @Post('notas/:id/atualizar')
  @HttpCode(200)
  @Perfis('ADMIN', 'FINANCEIRO')
  atualizar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.nfse.atualizar(u, id);
  }

  @Post('notas/:id/cancelar')
  @HttpCode(200)
  @Perfis('ADMIN', 'FINANCEIRO')
  cancelar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelarSchema)) d: z.infer<typeof cancelarSchema>) {
    return this.nfse.cancelar(u, id, d);
  }
}
