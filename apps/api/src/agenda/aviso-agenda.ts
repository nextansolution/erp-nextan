import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { and, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import type { UsuarioLogado } from '../common/auth';
import { numeroInternacional } from '../common/celular';
import { DbService } from '../db/db.service';
import { ModulosService } from '../modulos/modulos.service';
import { compromissos, pessoas, usuarios, whatsappMensagens } from '../db/schema';
import { Envio, TransporteWhatsapp } from '../whatsapp/cloud-api';
import { acesso, contaAtiva } from '../whatsapp/conta';
import { AgendaService, quando } from './agenda.service';

const JANELA_MS = 24 * 60 * 60 * 1000;
/** Aviso atrasado demais (servidor ficou fora do ar) não sai mais. */
const ATRASO_MAXIMO_MS = 60 * 60 * 1000;
const ADIAR_MIN = 15;

/** Botões do aviso. O id vai e volta pela Meta: agenda:<ação>:<id do compromisso>. */
export const BOTOES_AVISO = [
  { acao: 'ok', titulo: '👍 Ok' },
  { acao: 'adiar', titulo: `Lembrar em ${ADIAR_MIN} min` },
  { acao: 'desmarcar', titulo: 'Desmarcar' },
] as const;

/**
 * Aviso da agenda no WhatsApp do responsável, com resposta por botão:
 * Ok, Lembrar em 15 min ou Desmarcar. Roda a cada minuto, uma instância por vez.
 */
@Injectable()
export class AvisoAgendaService {
  private readonly log = new Logger('AvisoAgenda');
  private rodando = false;

  constructor(
    private readonly dbs: DbService,
    private readonly transporte: TransporteWhatsapp,
    private readonly agenda: AgendaService,
    private readonly modulos: ModulosService,
  ) {}

  @Interval(60_000)
  async rodarTodas() {
    if (process.env.ROTINAS_DESLIGADAS === 'true' || this.rodando) return;
    this.rodando = true;
    const cliente = await this.dbs.pool.connect();
    try {
      const { rows } = await cliente.query('select pg_try_advisory_lock(hashtext($1)) as ok', ['avisos_agenda']);
      if (!rows[0].ok) return;
      try {
        const empresas = await this.dbs.pool.query<{ id: string }>('select listar_empresas_ativas() as id');
        for (const { id } of empresas.rows) {
          try {
            const n = await this.enviarPendentes(id);
            if (n) this.log.log(`Empresa ${id}: ${n} aviso(s) da agenda`);
          } catch (e: any) {
            this.log.error(`Empresa ${id}: ${e?.message ?? e}`);
          }
        }
      } finally {
        await cliente.query('select pg_advisory_unlock(hashtext($1))', ['avisos_agenda']);
      }
    } finally {
      cliente.release();
      this.rodando = false;
    }
  }

  /** Manda os avisos que já deram a hora. Devolve quantos saíram. */
  async enviarPendentes(empresaId: string, agora = new Date()): Promise<number> {
    // Sem o módulo Agenda ou o WhatsApp ligados, os avisos ficam esperando (saem se o módulo voltar, até 1 h de atraso).
    const desligados = await this.modulos.desligados(empresaId);
    if (desligados.includes('agenda') || desligados.includes('whatsapp')) return 0;
    // Separa e marca como enviados na mesma transação: um aviso nunca sai duas vezes.
    const lote = await this.dbs.comEmpresa(empresaId, async (tx) => {
      const devidos = await tx
        .select({ c: compromissos, whatsapp: usuarios.whatsapp, pessoa: pessoas.nome, pessoaFantasia: pessoas.nomeFantasia })
        .from(compromissos)
        .innerJoin(usuarios, eq(usuarios.id, compromissos.responsavelId))
        .leftJoin(pessoas, eq(pessoas.id, compromissos.pessoaId))
        .where(and(eq(compromissos.status, 'AGENDADO'), isNull(compromissos.avisoEnviadoEm), lte(compromissos.avisoEm, agora)))
        .for('update', { of: compromissos, skipLocked: true })
        .limit(100);
      if (!devidos.length) return { devidos, conta: null };
      for (const d of devidos) await tx.update(compromissos).set({ avisoEnviadoEm: agora, avisoErro: null }).where(eq(compromissos.id, d.c.id));
      return { devidos, conta: await contaAtiva(tx) };
    });

    let enviados = 0;
    for (const { c, whatsapp, pessoa, pessoaFantasia } of lote.devidos) {
      let erro: string | null = null;
      const para = numeroInternacional(whatsapp);
      if (c.avisoEm && agora.getTime() - c.avisoEm.getTime() > ATRASO_MAXIMO_MS && c.inicio.getTime() < agora.getTime()) erro = 'Aviso não enviado: o horário já tinha passado';
      else if (!lote.conta) erro = 'O WhatsApp da empresa não está configurado (Integrações > WhatsApp)';
      else if (!para) erro = 'O responsável não tem WhatsApp no cadastro de usuários';
      else {
        try {
          await this.enviar(empresaId, c, para, pessoaFantasia || pessoa, lote.conta);
          enviados++;
        } catch (e: any) {
          erro = e?.message ?? 'Falha ao enviar';
        }
      }
      if (erro) {
        this.log.warn(`Compromisso ${c.id}: ${erro}`);
        await this.dbs.comEmpresa(empresaId, (tx) => tx.update(compromissos).set({ avisoErro: erro!.slice(0, 1000) }).where(eq(compromissos.id, c.id)));
      }
    }
    return enviados;
  }

  private async enviar(empresaId: string, c: typeof compromissos.$inferSelect, para: string, pessoa: string | null, conta: NonNullable<Awaited<ReturnType<typeof contaAtiva>>>) {
    const linhas = [`⏰ *Lembrete da agenda*`, `*${c.titulo}*`, `🗓️ ${quando(c)}`, ...(pessoa ? [`👤 ${pessoa}`] : []), ...(c.local ? [`📍 ${c.local}`] : [])];
    const texto = linhas.join('\n');

    // A Meta só deixa mandar mensagem livre se a pessoa escreveu para o número nas últimas 24 h.
    const [ultima] = await this.dbs.comEmpresa(empresaId, (tx) =>
      tx
        .select({ em: whatsappMensagens.criadoEm })
        .from(whatsappMensagens)
        .where(and(eq(whatsappMensagens.usuarioId, c.responsavelId), eq(whatsappMensagens.direcao, 'ENTRADA'), gte(whatsappMensagens.criadoEm, new Date(Date.now() - JANELA_MS))))
        .orderBy(desc(whatsappMensagens.criadoEm))
        .limit(1),
    );
    const botoes = BOTOES_AVISO.map((b) => ({ id: `agenda:${b.acao}:${c.id}`, titulo: b.titulo }));
    let envio: Envio;
    if (ultima) envio = { tipo: 'botoes', texto, botoes };
    else if (conta.modeloAgenda)
      envio = {
        tipo: 'modelo',
        nome: conta.modeloAgenda,
        idioma: conta.modeloIdioma,
        // Ordem combinada com o modelo da Meta: {{1}} compromisso, {{2}} quando, {{3}} cliente/local.
        parametros: [c.titulo, quando(c), [pessoa, c.local].filter(Boolean).join(' - ') || '-'],
        botoes: botoes.map((b) => b.id),
      };
    else throw new Error('Fora da janela de 24 h do WhatsApp e sem o modelo do aviso da agenda (Integrações > WhatsApp)');

    await this.transporte.enviar(acesso(conta), para, envio);
    await this.dbs.comEmpresa(empresaId, (tx) =>
      tx.insert(whatsappMensagens).values({ empresaId, usuarioId: c.responsavelId, numero: para, direcao: 'SAIDA', tipo: 'aviso', texto }),
    );
  }

  /** A pessoa tocou num botão do aviso. Devolve o texto de resposta. */
  async responder(u: UsuarioLogado, acao: string, id: string): Promise<string> {
    if (!/^[0-9a-f-]{36}$/.test(id)) return 'Não achei esse compromisso.';
    if ((await this.modulos.desligados(u.empresaId)).includes('agenda')) return 'A agenda não está ligada para a sua empresa.';
    const c = await this.agenda.obter(u, id).catch(() => null);
    if (!c) return 'Não achei esse compromisso.';
    if (c.responsavelId !== u.id && u.perfil !== 'ADMIN') return 'Esse compromisso é de outra pessoa.';
    if (c.status === 'CANCELADO') return `Esse compromisso já tinha sido desmarcado: ${c.titulo}`;
    switch (acao) {
      case 'ok':
        return `👍 Combinado: ${c.titulo}, ${c.quando}.`;
      case 'adiar': {
        await this.dbs.comEmpresa(u.empresaId, (tx) =>
          tx
            .update(compromissos)
            .set({ avisoEm: sql`now() + make_interval(mins => ${ADIAR_MIN})`, avisoEnviadoEm: null, avisoErro: null, atualizadoEm: new Date() })
            .where(eq(compromissos.id, id)),
        );
        return `⏰ Te lembro de novo em ${ADIAR_MIN} minutos.`;
      }
      case 'desmarcar':
        try {
          await this.agenda.mudarStatus(u, id, 'CANCELADO');
          return `❌ Desmarcado: ${c.titulo}, ${c.quando}.`;
        } catch (e: any) {
          return `Não consegui desmarcar: ${e?.message ?? 'erro'}`;
        }
      default:
        return 'Não entendi esse botão.';
    }
  }
}
