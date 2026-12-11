import { BadRequestException, Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AssistenteService } from '../assistente/assistente.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Publico, Usuario, UsuarioLogado } from '../common/auth';
import { cifrar } from '../common/cripto';
import { ZodPipe } from '../common/zod.pipe';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { contasWhatsapp } from '../db/schema';
import { TransporteWhatsapp } from './cloud-api';
import { acesso, ContaWhatsapp, credenciais } from './conta';
import { Transcritor } from './transcricao';
import { WhatsappService } from './whatsapp.service';
import { Modulo } from '../modulos/modulo.guard';
import { ModulosService } from '../modulos/modulos.service';

const id = z.string().trim().regex(/^\d{5,40}$/, 'Use só os números do identificador');
const nomeModelo = z
  .string()
  .trim()
  .max(120)
  .regex(/^[a-z0-9_]*$/, 'O nome do modelo na Meta usa só letras minúsculas, números e _')
  .nullable()
  .optional()
  .transform((v) => v || null);
const contaSchema = z.object({
  phoneNumberId: id,
  wabaId: id.nullable().optional().or(z.literal('').transform(() => null)),
  numeroExibicao: z.string().trim().max(30).nullable().optional(),
  /** Só entrada. Em branco = mantém o atual. */
  token: z.string().trim().max(1000).optional(),
  appSecret: z.string().trim().max(200).optional(),
  modeloBoleto: nomeModelo,
  modeloAgenda: nomeModelo,
  modeloIdioma: z.string().trim().min(2).max(10).default('pt_BR'),
  ativo: z.boolean().default(true),
});

const simularSchema = z
  .object({
    texto: z.string().trim().max(4000).optional(),
    /** Simulador: o "áudio" é digitado (no servidor de verdade, o Whisper transcreve). */
    audioTexto: z.string().trim().max(4000).optional(),
    /** Foto ou PDF em base64 (data URL ou só o conteúdo). */
    arquivo: z.object({ tipo: z.string().max(100), base64: z.string().max(14_000_000) }).optional(),
    botaoId: z.string().max(100).optional(),
  })
  .refine((d) => d.texto || d.audioTexto || d.arquivo || d.botaoId, 'Escreva uma mensagem');

function publica(c: ContaWhatsapp | undefined) {
  if (!c) return null;
  const { credenciaisCifradas, webhookToken, ...resto } = c;
  const cred = credenciais(c);
  return {
    ...resto,
    tokenConfigurado: !!cred.token,
    appSecretConfigurado: !!cred.appSecret,
    webhookCaminho: `/api/webhooks/whatsapp/${c.empresaId}/${webhookToken}`,
    tokenVerificacao: webhookToken,
  };
}

/** Configuração do número de WhatsApp da empresa e simulador de conversa. */
@Modulo('whatsapp')
@Controller('whatsapp')
export class WhatsappController {
  constructor(
    private readonly dbs: DbService,
    private readonly service: WhatsappService,
    private readonly transporte: TransporteWhatsapp,
    private readonly transcritor: Transcritor,
    private readonly assistente: AssistenteService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get('status')
  async status(@Usuario() u: UsuarioLogado) {
    const conta = await this.dbs.comEmpresa(u.empresaId, async (tx) => (await tx.select().from(contasWhatsapp))[0]);
    return {
      simulado: config.whatsappSimulado,
      configurado: !!conta?.ativo && !!credenciais(conta).token,
      audio: this.transcritor.ativo,
      assistente: (await this.assistente.situacao(u.empresaId)).ativo,
    };
  }

  @Get('conta')
  @Perfis('ADMIN')
  async obter(@Usuario() u: UsuarioLogado) {
    return publica(await this.dbs.comEmpresa(u.empresaId, async (tx) => (await tx.select().from(contasWhatsapp))[0]));
  }

  @Put('conta')
  @Perfis('ADMIN')
  salvar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(contaSchema)) d: z.infer<typeof contaSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(contasWhatsapp);
      const cred = { ...(antes ? credenciais(antes) : {}) };
      if (d.token) cred.token = d.token;
      if (d.appSecret) cred.appSecret = d.appSecret;
      const { token, appSecret, ...campos } = d;
      const valores = { ...campos, credenciaisCifradas: Object.keys(cred).length ? cifrar(cred) : null, ultimoErro: null, atualizadoEm: new Date() };
      const [depois] = antes
        ? await tx.update(contasWhatsapp).set(valores).where(eq(contasWhatsapp.id, antes.id)).returning()
        : await tx
            .insert(contasWhatsapp)
            .values({ ...valores, empresaId: u.empresaId, webhookToken: randomBytes(24).toString('hex') })
            .returning();
      // Na auditoria nunca vão o token e o segredo.
      await this.auditoria.registrar(tx, u, antes ? 'ALTERAR' : 'CRIAR', 'conta_whatsapp', depois.id, publica(antes), publica(depois));
      return publica(depois);
    });
  }

  @Post('conta/testar')
  @HttpCode(200)
  @Perfis('ADMIN')
  async testar(@Usuario() u: UsuarioLogado) {
    const conta = await this.dbs.comEmpresa(u.empresaId, async (tx) => (await tx.select().from(contasWhatsapp))[0]);
    if (!conta) throw new BadRequestException('Salve os dados do número antes de testar');
    try {
      const r = await this.transporte.consultarNumero(acesso(conta));
      await this.dbs.comEmpresa(u.empresaId, (tx) => tx.update(contasWhatsapp).set({ ultimoErro: null, numeroExibicao: conta.numeroExibicao || r.numero }).where(eq(contasWhatsapp.id, conta.id)));
      return { ok: true, mensagem: `Conectado: ${r.nome || 'número'} ${r.numero}`.trim() };
    } catch (e: any) {
      const m = e?.message ?? 'erro';
      await this.dbs.comEmpresa(u.empresaId, (tx) => tx.update(contasWhatsapp).set({ ultimoErro: m }).where(eq(contasWhatsapp.id, conta.id)));
      return { ok: false, mensagem: `A Meta não aceitou: ${m}` };
    }
  }

  /** Simulador: conversa com o ERP como se fosse pelo WhatsApp, sem passar pela Meta. */
  @Post('simulador')
  @HttpCode(200)
  simular(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(simularSchema)) d: z.infer<typeof simularSchema>) {
    if (d.botaoId) return this.service.simular(u, { tipo: 'botao', botaoId: d.botaoId, texto: d.texto });
    if (d.audioTexto) return this.service.simular(u, { tipo: 'audio', transcricao: d.audioTexto });
    if (d.arquivo) {
      const base64 = d.arquivo.base64.replace(/^data:[^,]*,/, '');
      const pdf = d.arquivo.tipo.includes('pdf');
      return this.service.simular(u, { tipo: pdf ? 'documento' : 'imagem', texto: d.texto, midia: { dados: Buffer.from(base64, 'base64'), tipo: d.arquivo.tipo } });
    }
    return this.service.simular(u, { tipo: 'texto', texto: d.texto });
  }

  @Get('simulador')
  historico(@Usuario() u: UsuarioLogado) {
    return this.service.historico(u);
  }
}

/** Avisos da Meta (mensagens recebidas). Público: a segurança é o token na URL + a assinatura do app. */
@Controller('webhooks/whatsapp')
export class WhatsappWebhookController {
  constructor(
    private readonly service: WhatsappService,
    private readonly modulos: ModulosService,
  ) {}

  @Publico()
  @Get(':empresaId/:token')
  verificar(
    @Param('empresaId', ParseUUIDPipe) empresaId: string,
    @Param('token') token: string,
    @Query('hub.mode') modo?: string,
    @Query('hub.challenge') desafio?: string,
    @Query('hub.verify_token') tokenVerificacao?: string,
  ) {
    return this.service.verificar(empresaId, token, modo, desafio, tokenVerificacao);
  }

  @Publico()
  @Post(':empresaId/:token')
  @HttpCode(200)
  async receber(@Param('empresaId', ParseUUIDPipe) empresaId: string, @Param('token') token: string, @Body() corpo: unknown, @Req() req: { rawBody?: Buffer }, @Headers('x-hub-signature-256') assinatura?: string) {
    // Módulo WhatsApp desligado: responde 200 para a Meta não insistir, mas não atende a mensagem.
    if ((await this.modulos.desligados(empresaId)).includes('whatsapp')) return { ok: true };
    return this.service.receber(empresaId, token, corpo, req.rawBody, assinatura);
  }
}
