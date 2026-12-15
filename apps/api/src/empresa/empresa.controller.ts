import { BadRequestException, Body, Controller, Delete, Get, NotFoundException, Patch, Put, Res, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { camposObservacaoSchema } from '../common/observacoes';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { empresaLogos, empresas } from '../db/schema';
import { MAX_LOGO, tipoLogo } from './logo';

/** Ordem dos campos de texto arrastada na OS/pedido (ids dos campos). */
const ordemCampos = z
  .array(z.string().regex(/^[a-z0-9-]{1,40}$/i))
  .max(60)
  .refine((l) => new Set(l).size === l.length, 'Campo repetido na ordem');

const alterarEmpresaSchema = z.object({
  razaoSocial: z.string().trim().min(2).max(200).optional(),
  nomeFantasia: z.string().trim().max(200).nullable().optional(),
  email: z.email().nullable().optional(),
  telefone: z.string().max(20).nullable().optional(),
  segmento: z.enum(['GERAL', 'INFORMATICA'], 'Escolha o tipo de empresa').optional(),
  garantiaPadraoDias: z.number().int('Garantia em dias inteiros').min(0).max(3650).nullable().optional(),
  camposObservacao: camposObservacaoSchema.optional(),
  ordemCamposOs: ordemCampos.optional(),
  ordemCamposPedido: ordemCampos.optional(),
  regimeTributario: z.enum(['MEI', 'SIMPLES', 'SIMPLES_EXCESSO', 'PRESUMIDO', 'REAL'], 'Escolha o regime tributário').nullable().optional(),
  inscricaoEstadual: z.string().trim().max(20).nullable().optional(),
  inscricaoMunicipal: z.string().trim().max(20).nullable().optional(),
  cep: z.string().trim().regex(/^\d{8}$/, 'CEP com 8 números').nullable().optional(),
  logradouro: z.string().trim().max(200).nullable().optional(),
  numero: z.string().trim().max(20).nullable().optional(),
  complemento: z.string().trim().max(100).nullable().optional(),
  bairro: z.string().trim().max(100).nullable().optional(),
  cidade: z.string().trim().max(100).nullable().optional(),
  uf: z.string().trim().length(2, 'UF com 2 letras').toUpperCase().nullable().optional(),
  whatsapp: z.string().trim().max(20).nullable().optional(),
  site: z.string().trim().max(200).nullable().optional(),
});

const logoSchema = z.object({
  conteudoBase64: z.string().min(1, 'Escolha a imagem da logo').max(1_500_000, 'Logo grande demais (máx. 1 MB)'),
});

/** Dados da própria empresa (o CNPJ não muda depois do cadastro). */
@Controller('empresa')
export class EmpresaController {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get()
  obter(@Usuario() u: UsuarioLogado) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [e] = await tx.select().from(empresas);
      const [l] = await tx.select({ atualizadoEm: empresaLogos.atualizadoEm }).from(empresaLogos);
      // logoVersao muda a cada troca: a tela usa para saber se tem logo e para não mostrar a antiga do cache.
      return { ...e, logoVersao: l ? l.atualizadoEm.getTime() : null };
    });
  }

  /** Logo da empresa (PNG ou JPEG). */
  @Get('logo')
  async logo(@Usuario() u: UsuarioLogado, @Res({ passthrough: true }) res: Response) {
    const [l] = await this.dbs.comEmpresa(u.empresaId, (tx) => tx.select().from(empresaLogos));
    if (!l) throw new NotFoundException('A empresa ainda não enviou a logo');
    res.set({ 'Content-Type': l.tipoConteudo, 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    return new StreamableFile(l.conteudo);
  }

  /** Envia (ou troca) a logo. Passa a sair no PDF e no e-mail da OS, nas impressões e no e-mail do boleto. */
  @Put('logo')
  @Perfis('ADMIN')
  enviarLogo(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(logoSchema)) d: z.infer<typeof logoSchema>) {
    const conteudo = Buffer.from(d.conteudoBase64.replace(/^data:[^,]*,/, ''), 'base64');
    const tipo = tipoLogo(conteudo);
    if (!tipo) throw new BadRequestException('A logo precisa ser uma imagem PNG ou JPG');
    if (conteudo.length > MAX_LOGO) throw new BadRequestException('Logo grande demais (máx. 1 MB)');
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select({ tipo: empresaLogos.tipoConteudo }).from(empresaLogos);
      const agora = new Date();
      await tx
        .insert(empresaLogos)
        .values({ empresaId: u.empresaId, tipoConteudo: tipo, conteudo, atualizadoEm: agora })
        .onConflictDoUpdate({ target: empresaLogos.empresaId, set: { tipoConteudo: tipo, conteudo, atualizadoEm: agora } });
      await this.auditoria.registrar(tx, u, antes ? 'ALTERAR' : 'CRIAR', 'logo_empresa', u.empresaId, antes ?? null, { tipo, tamanho: conteudo.length });
      return { logoVersao: agora.getTime() };
    });
  }

  /** Tira a logo: os documentos voltam a mostrar o nome da empresa no lugar. */
  @Delete('logo')
  @Perfis('ADMIN')
  tirarLogo(@Usuario() u: UsuarioLogado) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.delete(empresaLogos).returning({ tipo: empresaLogos.tipoConteudo });
      if (antes) await this.auditoria.registrar(tx, u, 'REMOVER', 'logo_empresa', u.empresaId, antes, null);
      return { logoVersao: null };
    });
  }

  @Patch()
  @Perfis('ADMIN')
  alterar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(alterarEmpresaSchema)) d: z.infer<typeof alterarEmpresaSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(empresas);
      const [depois] = await tx
        .update(empresas)
        .set({ ...d, atualizadoEm: new Date() })
        .where(eq(empresas.id, u.empresaId))
        .returning();
      await this.auditoria.registrar(tx, u, 'ALTERAR', 'empresa', u.empresaId, antes, depois);
      return depois;
    });
  }
}
