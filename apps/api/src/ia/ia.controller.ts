import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { cifrar } from '../common/cripto';
import { ZodPipe } from '../common/zod.pipe';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { configIa } from '../db/schema';
import { ajustarPedido, OPCOES_IA, ProvedorIa } from './provedor';

/** Modelos do Claude oferecidos na tela (o mais capaz primeiro). */
export const MODELOS_ANTHROPIC = [
  { id: 'claude-opus-5-5', nome: 'Claude Opus 5.5 (mais capaz)' },
  { id: 'claude-sonnet-5-5', nome: 'Claude Sonnet 5.5 (equilíbrio entre custo e qualidade)' },
  { id: 'claude-haiku-5-5', nome: 'Claude Haiku 5.5 (mais barato e rápido)' },
];

const salvarSchema = z.object({
  provedor: z.enum(['LOCAL', 'ANTHROPIC']),
  /** Só entrada. Em branco = mantém a atual. */
  chaveAnthropic: z
    .string()
    .trim()
    .max(300)
    .optional()
    .refine((v) => !v || v.startsWith('sk-ant-'), 'A chave da Anthropic começa com sk-ant-'),
  modeloAnthropic: z.enum(MODELOS_ANTHROPIC.map((m) => m.id) as [string, ...string[]]).default('claude-opus-5-5'),
});

const publica = (c: typeof configIa.$inferSelect | undefined) => ({
  provedor: c?.provedor ?? null,
  modeloAnthropic: c?.modeloAnthropic ?? config.anthropicModelo,
  chaveConfigurada: !!c?.chaveAnthropicCifrada,
  ultimoErro: c?.ultimoErro ?? null,
});

/** Escolha da IA da empresa (Configurações > Integrações > Inteligência artificial). */
@Controller('ia')
@Perfis('ADMIN')
export class IaController {
  constructor(
    private readonly dbs: DbService,
    private readonly ia: ProvedorIa,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get()
  async obter(@Usuario() u: UsuarioLogado) {
    const [c] = await this.dbs.comEmpresa(u.empresaId, (tx) => tx.select().from(configIa));
    const r = await this.ia.obter(u.empresaId);
    return {
      ...publica(c),
      emUso: r.cliente ? { provedor: r.local ? 'LOCAL' : 'ANTHROPIC', nome: r.nome, modelo: r.modelo } : null,
      motivo: r.cliente ? null : r.motivo,
      localInstalada: !!config.iaLocalUrl,
      chaveNoServidor: !!config.anthropicChave,
      opcoes: OPCOES_IA,
      modelos: MODELOS_ANTHROPIC,
    };
  }

  @Put()
  salvar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(salvarSchema)) d: z.infer<typeof salvarSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(configIa);
      const valores = {
        provedor: d.provedor,
        modeloAnthropic: d.modeloAnthropic,
        ...(d.chaveAnthropic ? { chaveAnthropicCifrada: cifrar({ chave: d.chaveAnthropic }) } : {}),
        ultimoErro: null,
        atualizadoEm: new Date(),
      };
      const [depois] = antes
        ? await tx.update(configIa).set(valores).where(eq(configIa.id, antes.id)).returning()
        : await tx.insert(configIa).values({ ...valores, empresaId: u.empresaId }).returning();
      // A chave nunca vai para a auditoria.
      await this.auditoria.registrar(tx, u, antes ? 'ALTERAR' : 'CRIAR', 'config_ia', depois.id, antes ? publica(antes) : null, publica(depois));
      return publica(depois);
    });
  }

  /** Manda uma pergunta curta para a IA escolhida e mede o tempo. */
  @Post('testar')
  @HttpCode(200)
  async testar(@Usuario() u: UsuarioLogado) {
    const r = await this.ia.obter(u.empresaId);
    if (!r.cliente) return { ok: false, mensagem: r.motivo };
    const inicio = Date.now();
    try {
      const m = await r.cliente.messages.create(
        ajustarPedido({ model: r.modelo, max_tokens: 200, messages: [{ role: 'user' as const, content: 'Responda só com a palavra: funcionando' }] }, r.local),
      );
      const texto = m.content
        .filter((b): b is Anthropic.TextBlock => b.type === 'text')
        .map((b) => b.text)
        .join(' ')
        .trim();
      await this.dbs.comEmpresa(u.empresaId, (tx) => tx.update(configIa).set({ ultimoErro: null }));
      const tempo = ((Date.now() - inicio) / 1000).toFixed(1);
      if (!texto) return { ok: false, mensagem: `${r.nome} respondeu em ${tempo} s, mas sem texto. Tente de novo; se repetir, avise o suporte.` };
      return { ok: true, mensagem: `${r.nome} respondeu em ${tempo} s: "${texto.slice(0, 80)}"` };
    } catch (e: any) {
      const m = e instanceof Anthropic.AuthenticationError ? 'chave inválida' : (e?.message ?? 'erro');
      await this.dbs.comEmpresa(u.empresaId, (tx) => tx.update(configIa).set({ ultimoErro: String(m).slice(0, 500) }));
      return { ok: false, mensagem: `${r.nome} não respondeu: ${m}` };
    }
  }
}
