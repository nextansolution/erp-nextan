import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type Anthropic from '@anthropic-ai/sdk';
import { and, desc, eq, gte, isNotNull, sql } from 'drizzle-orm';
import { AgendaController } from '../agenda/agenda.controller';
import { compromissoSchema, remarcarSchema } from '../agenda/agenda.schemas';
import { textoAviso } from '../agenda/agenda.service';
import { AvisoAgendaService } from '../agenda/aviso-agenda';
import { AssistenteService, RespostaAssistente } from '../assistente/assistente.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { ModulosService } from '../modulos/modulos.service';
import type { UsuarioLogado } from '../common/auth';
import { chaveCelular, numeroInternacional } from '../common/celular';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { mensagens, pessoas, usuarios, whatsappMensagens, whatsappPendencias } from '../db/schema';
import { avulsoSchema, baixaSchema, despesaSchema, enviarEmailSchema, LancamentosController } from '../financeiro/lancamentos.controller';
import { assinaturaValida, Envio, Midia, TransporteWhatsapp } from './cloud-api';
import { acesso, ContaWhatsapp, contaAtiva, credenciais } from './conta';
import { Transcritor } from './transcricao';

/** Mensagem que chegou, já com o arquivo baixado (áudio, foto, PDF). */
export interface Recebida {
  idExterno: string | null;
  tipo: 'texto' | 'audio' | 'imagem' | 'documento' | 'botao' | 'outro';
  texto?: string;
  midia?: Midia;
  /** Id do botão tocado (Confirmar/Cancelar). */
  botaoId?: string;
  /** Simulador: o "áudio" já vem como texto, sem passar pelo Whisper. */
  transcricao?: string;
}

type Responder = (e: Envio) => Promise<void>;

const VALIDADE_PENDENCIA_MS = 24 * 60 * 60 * 1000;
const HISTORICO_MS = 2 * 60 * 60 * 1000;
const MAX_MIDIA = 10 * 1024 * 1024;
const PALAVRAS_CONFIRMAR = /^(sim|s|confirmar|confirmo|confirma|ok|pode)[.! ]*$/i;
const PALAVRAS_CANCELAR = /^(n[aã]o|cancelar|cancela)[.! ]*$/i;
const PERFIS_FINANCEIRO = new Set(['ADMIN', 'FINANCEIRO']);
const PERFIS_AGENDA = new Set(['ADMIN', 'FINANCEIRO', 'OPERACIONAL']);

/**
 * WhatsApp da equipe com o ERP: a pessoa manda texto, áudio, foto do cupom ou
 * do boleto; o assistente (Claude) entende e devolve a ação com os botões
 * Confirmar/Cancelar. Só ao tocar em Confirmar a ação roda, pela mesma rota da
 * tela e com o perfil de quem confirmou (regra: IA nunca age sozinha).
 */
@Injectable()
export class WhatsappService {
  private readonly log = new Logger('WhatsApp');
  /** Processamentos em andamento (os testes esperam por eles). */
  readonly emAndamento = new Set<Promise<void>>();

  constructor(
    private readonly dbs: DbService,
    private readonly transporte: TransporteWhatsapp,
    private readonly transcritor: Transcritor,
    private readonly assistente: AssistenteService,
    private readonly auditoria: AuditoriaService,
    private readonly moduleRef: ModuleRef,
    private readonly avisoAgenda: AvisoAgendaService,
    private readonly modulos: ModulosService,
  ) {}

  // ---------------------------------------------------------------- webhook

  /** GET do webhook: a Meta confere o "Verify token" ao cadastrar a URL. */
  async verificar(empresaId: string, token: string, modo?: string, desafio?: string, tokenVerificacao?: string) {
    const conta = await this.dbs.comEmpresa(empresaId, (tx) => contaAtiva(tx)).catch(() => null);
    if (!conta || conta.webhookToken !== token || modo !== 'subscribe' || tokenVerificacao !== token) throw new ForbiddenException();
    return desafio ?? '';
  }

  /**
   * POST do webhook. Confere a assinatura, separa as mensagens e responde logo
   * (a Meta reenvia se demorar); o trabalho com o Claude continua em segundo plano.
   */
  async receber(empresaId: string, token: string, corpo: any, corpoBruto: Buffer | undefined, assinatura: string | undefined) {
    const conta = await this.dbs.comEmpresa(empresaId, (tx) => contaAtiva(tx)).catch(() => null);
    if (!conta || conta.webhookToken !== token) {
      this.log.warn('Aviso da Meta recusado: endereço (URL) do webhook não confere com o da tela do WhatsApp, ou a conta está inativa');
      throw new NotFoundException();
    }
    const { appSecret } = credenciais(conta);
    if (appSecret) {
      if (!corpoBruto || !assinaturaValida(corpoBruto, assinatura, appSecret)) {
        this.log.warn('Aviso da Meta recusado: assinatura inválida. Confira a "Chave secreta do app" (App Secret) na tela do WhatsApp');
        throw new ForbiddenException('Assinatura inválida');
      }
    } else if (!config.whatsappSimulado) {
      this.log.warn('Aviso da Meta recusado: falta a chave secreta do app (App Secret) na tela do WhatsApp');
      throw new ForbiddenException('Falta o segredo do app (App Secret) em Integrações > WhatsApp');
    }
    const qtd = (corpo?.entry ?? []).flatMap((e: any) => e?.changes ?? []).reduce((n: number, c: any) => n + (c?.value?.messages?.length ?? 0), 0);
    this.log.log(`Aviso da Meta recebido: ${qtd} mensagem(ns)`);

    for (const entry of corpo?.entry ?? []) {
      for (const ch of entry?.changes ?? []) {
        const v = ch?.value;
        if (v?.metadata?.phone_number_id && v.metadata.phone_number_id !== conta.phoneNumberId) {
          this.log.warn(`Aviso de outro número (Phone number ID ${v.metadata.phone_number_id}), diferente do configurado no ERP: ignorado`);
          continue;
        }
        for (const m of v?.messages ?? []) {
          const p = this.processarDaMeta(conta, m).catch((e) => this.log.error(`Mensagem ${m?.id}: ${e?.message ?? e}`));
          this.emAndamento.add(p);
          void p.finally(() => this.emAndamento.delete(p));
        }
      }
    }
    return { ok: true };
  }

  private async processarDaMeta(conta: ContaWhatsapp, m: any) {
    const de = numeroInternacional(String(m?.from ?? ''));
    if (!de) return;
    const responder: Responder = async (e) => {
      try {
        await this.transporte.enviar(acesso(conta), de, e);
      } catch (err: any) {
        this.log.warn(`Resposta para ${de.slice(0, 4)}…${de.slice(-4)} não saiu: ${err?.message}`);
      }
    };

    const usuario = await this.usuarioDoCelular(conta.empresaId, de);
    if (!usuario) {
      this.log.log(`Mensagem de ${de.slice(0, 4)}…${de.slice(-4)}: não é celular de usuário (Configurações > Usuários); tratada como cliente`);
      return this.registrarCliente(conta, de, m);
    }
    this.log.log(`Mensagem de ${usuario.nome ?? 'usuário'} (${m?.type ?? '?'}): atendendo`);

    let r: Recebida;
    try {
      r = await this.normalizar(conta, m);
    } catch (e: any) {
      await responder({ tipo: 'texto', texto: `Não consegui abrir o arquivo: ${e?.message ?? 'erro'}. Tente mandar de novo.` });
      return;
    }
    await this.atender(usuario, de, r, responder);
  }

  /** Mensagem de um número que não é da equipe: se for cliente, entra no histórico dele (abre a janela de 24 h). */
  private async registrarCliente(conta: ContaWhatsapp, de: string, m: any) {
    await this.dbs.comEmpresa(conta.empresaId, async (tx) => {
      const candidatos = await tx
        .select({ id: pessoas.id, whatsapp: pessoas.whatsapp, telefone: pessoas.telefone })
        .from(pessoas)
        .where(isNotNull(pessoas.whatsapp));
      const chave = chaveCelular(de);
      const p = candidatos.find((c) => chaveCelular(c.whatsapp) === chave);
      if (!p) return;
      const texto = m?.text?.body ?? m?.image?.caption ?? m?.document?.caption ?? (m?.type === 'audio' ? '[áudio]' : `[${m?.type ?? 'mensagem'}]`);
      await tx
        .insert(mensagens)
        .values({ empresaId: conta.empresaId, pessoaId: p.id, canal: 'WHATSAPP', direcao: 'ENTRADA', status: 'RECEBIDA', de, para: conta.numeroExibicao ?? conta.phoneNumberId, texto: String(texto).slice(0, 4000), idMensagem: m?.id ?? null })
        .onConflictDoNothing();
    });
  }

  private async normalizar(conta: ContaWhatsapp, m: any): Promise<Recebida> {
    const idExterno = m?.id ?? null;
    const baixar = async (id: string) => {
      const midia = await this.transporte.baixarMidia(acesso(conta), id);
      if (midia.dados.length > MAX_MIDIA) throw new Error('arquivo maior que 10 MB');
      return midia;
    };
    switch (m?.type) {
      case 'text':
        return { idExterno, tipo: 'texto', texto: String(m.text?.body ?? '') };
      case 'interactive':
        return { idExterno, tipo: 'botao', botaoId: m.interactive?.button_reply?.id, texto: m.interactive?.button_reply?.title };
      case 'button':
        return { idExterno, tipo: 'botao', botaoId: m.button?.payload, texto: m.button?.text };
      case 'audio':
        return { idExterno, tipo: 'audio', midia: await baixar(m.audio.id) };
      case 'image':
        return { idExterno, tipo: 'imagem', texto: m.image?.caption, midia: await baixar(m.image.id) };
      case 'document':
        return { idExterno, tipo: 'documento', texto: m.document?.caption, midia: await baixar(m.document.id) };
      default:
        return { idExterno, tipo: 'outro' };
    }
  }

  /** Acha o usuário ativo da empresa pelo celular (aceita o número com ou sem o 9). */
  private async usuarioDoCelular(empresaId: string, numero: string): Promise<UsuarioLogado | null> {
    const lista = await this.dbs.db
      .select({ id: usuarios.id, empresaId: usuarios.empresaId, perfil: usuarios.perfil, nome: usuarios.nome, whatsapp: usuarios.whatsapp })
      .from(usuarios)
      .where(and(eq(usuarios.empresaId, empresaId), eq(usuarios.ativo, true), isNotNull(usuarios.whatsapp)));
    const chave = chaveCelular(numero);
    const u = lista.find((x) => chaveCelular(x.whatsapp) === chave);
    return u ? { id: u.id, empresaId: u.empresaId, perfil: u.perfil, nome: u.nome } : null;
  }

  // ------------------------------------------------------------- atendimento

  /** Simulador da tela: a mesma conversa, sem a Meta. As respostas voltam na requisição. */
  async simular(u: UsuarioLogado, r: Omit<Recebida, 'idExterno'>) {
    const respostas: Envio[] = [];
    await this.atender(u, 'simulador', { ...r, idExterno: null }, async (e) => {
      respostas.push(e);
    });
    return { respostas };
  }

  /** Últimas mensagens do simulador/WhatsApp do usuário. */
  historico(u: UsuarioLogado) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const linhas = await tx
        .select({ id: whatsappMensagens.id, direcao: whatsappMensagens.direcao, tipo: whatsappMensagens.tipo, texto: whatsappMensagens.texto, criadoEm: whatsappMensagens.criadoEm })
        .from(whatsappMensagens)
        .where(eq(whatsappMensagens.usuarioId, u.id))
        .orderBy(desc(whatsappMensagens.criadoEm))
        .limit(40);
      return linhas.reverse();
    });
  }

  async atender(u: UsuarioLogado, numero: string, r: Recebida, responderBruto: Responder) {
    // Mesma mensagem reenviada pela Meta: ignora.
    const novo = await this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [m] = await tx
        .insert(whatsappMensagens)
        .values({ empresaId: u.empresaId, usuarioId: u.id, numero, direcao: 'ENTRADA', tipo: r.tipo, texto: r.texto ?? null, idExterno: r.idExterno })
        .onConflictDoNothing()
        .returning({ id: whatsappMensagens.id });
      return m;
    });
    if (!novo) return;

    const responder: Responder = async (e) => {
      await responderBruto(e);
      const texto = e.tipo === 'texto' || e.tipo === 'botoes' ? e.texto : e.tipo === 'documento' ? `[documento] ${e.nomeArquivo}` : `[modelo] ${e.nome}`;
      await this.dbs.comEmpresa(u.empresaId, (tx) =>
        tx.insert(whatsappMensagens).values({ empresaId: u.empresaId, usuarioId: u.id, numero, direcao: 'SAIDA', tipo: e.tipo === 'botoes' ? 'botoes' : 'texto', texto }),
      );
    };

    try {
      // 0) Botão do aviso da agenda (Ok, Lembrar em 15 min, Desmarcar).
      if (r.tipo === 'botao' && r.botaoId?.startsWith('agenda:')) {
        const [, acao, id] = r.botaoId.split(':');
        return await responder({ tipo: 'texto', texto: await this.avisoAgenda.responder(u, acao, id ?? '') });
      }

      // 1) Botão Confirmar/Cancelar, ou "sim"/"não" digitado com uma pendência só.
      const decisao = await this.decisao(u, r);
      if (decisao) return await this.resolver(u, decisao.id, decisao.confirmar, responder);

      const ia = await this.assistente.situacao(u.empresaId);
      if (!ia.ativo) return await responder({ tipo: 'texto', texto: `O assistente do ERP ainda não foi ligado. ${ia.motivo ?? ''}`.trim() });

      // 2) Monta o que o Claude vai ler.
      const conteudo: Anthropic.ContentBlockParam[] = [];
      if (r.tipo === 'audio') {
        if (r.transcricao === undefined && !this.transcritor.ativo) return await responder({ tipo: 'texto', texto: 'Ainda não consigo ouvir áudio por aqui. Mande por texto, por favor.' });
        const texto = r.transcricao ?? (await this.transcritor.transcrever(r.midia!.dados, r.midia!.tipo));
        if (!texto) return await responder({ tipo: 'texto', texto: 'Não entendi o áudio. Pode repetir ou mandar por texto?' });
        await this.dbs.comEmpresa(u.empresaId, (tx) => tx.update(whatsappMensagens).set({ texto }).where(eq(whatsappMensagens.id, novo.id)));
        conteudo.push({ type: 'text', text: `(áudio transcrito) ${texto}` });
      } else if (r.tipo === 'imagem' && r.midia) {
        const tipo = r.midia.tipo.split(';')[0];
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(tipo)) return await responder({ tipo: 'texto', texto: 'Não consigo ler esse tipo de imagem. Mande em JPG ou PNG.' });
        conteudo.push({ type: 'image', source: { type: 'base64', media_type: tipo as 'image/jpeg', data: r.midia.dados.toString('base64') } });
        conteudo.push({ type: 'text', text: r.texto?.trim() || 'Foto enviada pelo WhatsApp (cupom, nota ou boleto?). Veja o que é e proponha o lançamento.' });
      } else if (r.tipo === 'documento' && r.midia) {
        if (!r.midia.tipo.includes('pdf')) return await responder({ tipo: 'texto', texto: 'Por enquanto só leio documentos em PDF ou fotos.' });
        if (ia.provedor === 'LOCAL') return await responder({ tipo: 'texto', texto: 'A IA gratuita do servidor não lê PDF. Mande uma foto do boleto ou digite o valor e o vencimento.' });
        conteudo.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: r.midia.dados.toString('base64') } });
        conteudo.push({ type: 'text', text: r.texto?.trim() || 'PDF enviado pelo WhatsApp (boleto ou nota?). Veja o que é e proponha o lançamento.' });
      } else if ((r.tipo === 'texto' || r.tipo === 'botao') && r.texto?.trim()) {
        conteudo.push({ type: 'text', text: r.texto.trim().slice(0, 4000) });
      } else {
        return await responder({ tipo: 'texto', texto: 'Recebi, mas não sei ler esse tipo de mensagem. Mande texto, áudio, foto ou PDF.' });
      }

      const anteriores = await this.conversaRecente(u, numero, novo.id);
      let resposta: RespostaAssistente;
      try {
        resposta = await this.assistente.conversarWhatsapp(u, [...anteriores, { role: 'user', content: conteudo }]);
      } catch (e: any) {
        return await responder({ tipo: 'texto', texto: e?.message ?? 'O assistente está indisponível no momento.' });
      }

      if (resposta.resposta) await responder({ tipo: 'texto', texto: resposta.resposta });
      for (const p of resposta.propostas) {
        const [pend] = await this.dbs.comEmpresa(u.empresaId, (tx) =>
          tx
            .insert(whatsappPendencias)
            .values({ empresaId: u.empresaId, usuarioId: u.id, tipo: p.tipo, titulo: p.titulo.slice(0, 300), detalhes: p.detalhes.filter(Boolean), requisicao: p.requisicao, expiraEm: new Date(Date.now() + VALIDADE_PENDENCIA_MS) })
            .returning(),
        );
        await responder({
          tipo: 'botoes',
          texto: [`*${p.titulo}*`, ...p.detalhes.filter(Boolean).map((d) => `• ${d}`), '', 'Confirma?'].join('\n'),
          botoes: [
            { id: `confirmar:${pend.id}`, titulo: 'Confirmar' },
            { id: `cancelar:${pend.id}`, titulo: 'Cancelar' },
          ],
        });
      }
    } catch (e: any) {
      this.log.error(`Atendimento de ${u.nome}: ${e?.message ?? e}`);
      await this.dbs.comEmpresa(u.empresaId, (tx) => tx.update(whatsappMensagens).set({ erro: String(e?.message ?? e).slice(0, 1000) }).where(eq(whatsappMensagens.id, novo.id)));
      await responder({ tipo: 'texto', texto: 'Tive um problema para processar sua mensagem. Tente de novo em instantes.' });
    }
  }

  /** Conversa das últimas 2 horas, para o Claude entender "e o almoço também" ou responder a uma pergunta dele. */
  private async conversaRecente(u: UsuarioLogado, numero: string, exceto: string): Promise<Anthropic.MessageParam[]> {
    const linhas = await this.dbs.comEmpresa(u.empresaId, (tx) =>
      tx
        .select({ id: whatsappMensagens.id, direcao: whatsappMensagens.direcao, texto: whatsappMensagens.texto })
        .from(whatsappMensagens)
        .where(and(eq(whatsappMensagens.usuarioId, u.id), eq(whatsappMensagens.numero, numero), gte(whatsappMensagens.criadoEm, new Date(Date.now() - HISTORICO_MS))))
        .orderBy(desc(whatsappMensagens.criadoEm))
        .limit(12),
    );
    const msgs: Anthropic.MessageParam[] = [];
    for (const l of linhas.reverse()) {
      if (l.id === exceto || !l.texto) continue;
      const role = l.direcao === 'ENTRADA' ? 'user' : 'assistant';
      const ultimo = msgs[msgs.length - 1];
      if (ultimo?.role === role) ultimo.content = `${ultimo.content}\n${l.texto}`;
      else msgs.push({ role, content: l.texto });
    }
    // A conversa precisa começar pelo usuário e terminar no assistente (a mensagem nova vem depois).
    while (msgs.length && msgs[0].role !== 'user') msgs.shift();
    if (msgs.length && msgs[msgs.length - 1].role === 'user') msgs.pop();
    return msgs;
  }

  private async decisao(u: UsuarioLogado, r: Recebida): Promise<{ id: string; confirmar: boolean } | null> {
    if (r.tipo === 'botao' && r.botaoId) {
      const [acao, id] = r.botaoId.split(':');
      if ((acao === 'confirmar' || acao === 'cancelar') && id) return { id, confirmar: acao === 'confirmar' };
    }
    if (r.tipo !== 'texto' || !r.texto) return null;
    const texto = r.texto.trim();
    const confirmar = PALAVRAS_CONFIRMAR.test(texto);
    if (!confirmar && !PALAVRAS_CANCELAR.test(texto)) return null;
    const abertas = await this.dbs.comEmpresa(u.empresaId, (tx) =>
      tx
        .select({ id: whatsappPendencias.id })
        .from(whatsappPendencias)
        .where(and(eq(whatsappPendencias.usuarioId, u.id), eq(whatsappPendencias.status, 'AGUARDANDO'), sql`${whatsappPendencias.expiraEm} > now()`)),
    );
    return abertas.length === 1 ? { id: abertas[0].id, confirmar } : null;
  }

  /** Confirmar executa a ação pela mesma rota da tela, com o perfil de quem confirmou. */
  async resolver(u: UsuarioLogado, id: string, confirmar: boolean, responder: Responder) {
    const pend = await this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [p] = await tx.select().from(whatsappPendencias).where(and(eq(whatsappPendencias.id, id), eq(whatsappPendencias.usuarioId, u.id))).for('update');
      if (!p) return null;
      if (p.status === 'AGUARDANDO' && p.expiraEm.getTime() < Date.now()) {
        await tx.update(whatsappPendencias).set({ status: 'EXPIRADA', resolvidaEm: new Date() }).where(eq(whatsappPendencias.id, id));
        return { ...p, status: 'EXPIRADA' as const };
      }
      if (p.status !== 'AGUARDANDO') return p;
      // Marca já, para um toque duplo no botão não lançar duas vezes.
      const [x] = await tx
        .update(whatsappPendencias)
        .set({ status: confirmar ? 'CONFIRMADA' : 'CANCELADA', resolvidaEm: new Date() })
        .where(eq(whatsappPendencias.id, id))
        .returning();
      return { ...x, status: 'AGUARDANDO' as const };
    });
    if (!pend) return responder({ tipo: 'texto', texto: 'Não achei essa ação. Mande o pedido de novo.' });
    if (pend.status === 'EXPIRADA') return responder({ tipo: 'texto', texto: `Essa ação expirou (vale 24 horas): ${pend.titulo}. Mande o pedido de novo.` });
    if (pend.status !== 'AGUARDANDO') return responder({ tipo: 'texto', texto: `Essa ação já foi ${pend.status === 'CONFIRMADA' ? 'confirmada' : pend.status === 'CANCELADA' ? 'cancelada' : 'tratada'}: ${pend.titulo}` });
    if (!confirmar) return responder({ tipo: 'texto', texto: `Cancelado. Nada foi lançado: ${pend.titulo}` });

    try {
      const feito: any = await this.executar(u, pend.requisicao);
      await this.dbs.comEmpresa(u.empresaId, (tx) => tx.update(whatsappPendencias).set({ resultado: 'ok' }).where(eq(whatsappPendencias.id, id)));
      // Compromisso marcado: diz quando o aviso vai chegar.
      const aviso =
        feito?.status === 'AGENDADO' && 'avisoEm' in feito
          ? feito.avisoEm
            ? `\n⏰ Te aviso aqui no WhatsApp ${textoAviso(feito.avisoMinutos)}.`
            : '\nSem aviso no WhatsApp para este compromisso.'
          : '';
      await responder({ tipo: 'texto', texto: `✅ Feito: ${pend.titulo}${aviso}` });
    } catch (e: any) {
      const motivo = e?.response?.message ? [].concat(e.response.message).join('; ') : (e?.message ?? 'erro');
      await this.dbs.comEmpresa(u.empresaId, (tx) => tx.update(whatsappPendencias).set({ status: 'ERRO', resultado: String(motivo).slice(0, 1000) }).where(eq(whatsappPendencias.id, id)));
      await responder({ tipo: 'texto', texto: `❌ Não foi feito: ${motivo}` });
    }
  }

  /** As mesmas rotas que a tela chamaria, com o perfil de quem confirmou: financeiro (ADMIN/FINANCEIRO) e agenda (menos LEITURA). */
  private async executar(u: UsuarioLogado, r: { metodo: 'POST'; caminho: string; corpo: Record<string, unknown> }) {
    const ler = <T>(esquema: { safeParse: (v: unknown) => any }, v: unknown): T => {
      const x = esquema.safeParse(v);
      if (!x.success) throw new BadRequestException(x.error.issues.map((i: any) => i.message).join('; '));
      return x.data;
    };
    const ag = r.caminho.match(/^\/agenda(?:\/([0-9a-f-]{36})\/(cancelar|remarcar))?$/);
    if (ag) {
      if (r.metodo !== 'POST') throw new BadRequestException('Ação desconhecida');
      if (!PERFIS_AGENDA.has(u.perfil)) throw new ForbiddenException('Seu perfil não tem acesso a esta função');
      if ((await this.modulos.desligados(u.empresaId)).includes('agenda')) throw new ForbiddenException('O módulo Agenda não está ligado para a sua empresa');
      const agenda = this.moduleRef.get(AgendaController, { strict: false });
      const [, cid, acaoAgenda] = ag;
      if (!cid) return agenda.criar(u, ler(compromissoSchema, { ...r.corpo, origem: 'WHATSAPP' }));
      if (acaoAgenda === 'cancelar') return agenda.cancelar(u, cid);
      return agenda.remarcar(u, cid, ler(remarcarSchema, r.corpo));
    }
    if (!PERFIS_FINANCEIRO.has(u.perfil)) throw new ForbiddenException('Seu perfil não tem acesso a esta função');
    const ctrl = this.moduleRef.get(LancamentosController, { strict: false });
    const m = r.caminho.match(/^\/lancamentos(?:\/([0-9a-f-]{36})\/(baixa|enviar-whatsapp|enviar-email)|\/(despesa))?$/);
    if (r.metodo !== 'POST' || !m) throw new BadRequestException('Ação desconhecida');
    const [, id, acao, despesa] = m;
    if (despesa) return ctrl.despesa(u, ler(despesaSchema, r.corpo));
    if (!id) return ctrl.avulso(u, ler(avulsoSchema, r.corpo));
    if (acao === 'baixa') return ctrl.baixa(u, id, ler(baixaSchema, r.corpo));
    if (acao === 'enviar-whatsapp') return ctrl.enviarWhatsapp(u, id);
    return ctrl.enviarEmail(u, id, ler(enviarEmailSchema, r.corpo));
  }
}
