import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { desc, eq, inArray } from 'drizzle-orm';
import { simpleParser } from 'mailparser';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { decifrar } from '../common/cripto';
import { DbService, Tx } from '../db/db.service';
import { contasEmail, mensagens } from '../db/schema';
import { AcessoEmail, Anexo, TransporteEmail } from './transporte';

type Autor = { id: string | null; empresaId: string };
type ContaEmail = typeof contasEmail.$inferSelect;
export type Mensagem = typeof mensagens.$inferSelect;

export interface NovoEmail {
  pessoaId: string;
  lancamentoId?: string | null;
  cobrancaId?: string | null;
  para: string[];
  assunto: string;
  texto: string;
  html?: string;
  /** Mensagem (recebida) que está sendo respondida: costura a conversa. */
  respostaDe?: Mensagem | null;
  /** Arquivos anexados (ex.: XML da NFS-e). Vão no e-mail, mas não ficam guardados em `mensagens`. */
  anexos?: Anexo[];
}

const MAX_TEXTO = 100_000;
const corta = (s: string | null | undefined, n: number) => (s ? s.slice(0, n) : null);
/** Extrai os Message-IDs (<...>) de um cabeçalho. */
const ids = (s: string | string[] | null | undefined): string[] => (Array.isArray(s) ? s.join(' ') : (s ?? '')).match(/<[^<>\s]+>/g) ?? [];

/** Separa uma lista de e-mails digitada ("a@x.com; b@y.com") em endereços. */
export function listaDeEmails(texto: string | null | undefined): string[] {
  return [...new Set((texto ?? '').split(/[;,\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))];
}

/**
 * Envia e-mails pela caixa da empresa e lê as respostas dos clientes.
 * Tudo fica no histórico (`mensagens`), ligado ao cliente e, quando houver, ao lançamento.
 */
@Injectable()
export class EmailService {
  private readonly log = new Logger('E-mail');

  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
    private readonly transporte: TransporteEmail,
  ) {}

  async conta(tx: Tx): Promise<ContaEmail | undefined> {
    const [c] = await tx.select().from(contasEmail).where(eq(contasEmail.ativo, true));
    return c;
  }

  acesso(c: ContaEmail): AcessoEmail {
    const senha = c.senhaCifrada ? decifrar<{ senha: string }>(c.senhaCifrada).senha : '';
    return {
      endereco: c.endereco,
      usuario: c.usuario,
      senha,
      smtpHost: c.smtpHost,
      smtpPorta: c.smtpPorta,
      smtpSeguro: c.smtpSeguro,
      imapHost: c.imapHost,
      imapPorta: c.imapPorta,
      imapSeguro: c.imapSeguro,
      pastaEntrada: c.pastaEntrada,
      pastaEnviados: c.pastaEnviados,
    };
  }

  /**
   * Envia e guarda no histórico. Falha do servidor de e-mail não lança erro:
   * a mensagem volta com status ERRO e o motivo, para aparecer na tela.
   */
  async enviar(autor: Autor, d: NovoEmail): Promise<Mensagem> {
    const preparo = await this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const conta = await this.conta(tx);
      if (!conta) throw new BadRequestException('Configure o e-mail da empresa em Configurações antes de enviar');
      const dominio = conta.endereco.split('@')[1] || 'erp.local';
      const referencias = d.respostaDe ? [...ids(d.respostaDe.referencias), ...ids(d.respostaDe.idMensagem)] : [];
      const [m] = await tx
        .insert(mensagens)
        .values({
          empresaId: autor.empresaId,
          pessoaId: d.pessoaId,
          lancamentoId: d.lancamentoId ?? null,
          cobrancaId: d.cobrancaId ?? null,
          canal: 'EMAIL',
          direcao: 'SAIDA',
          status: d.para.length ? 'PENDENTE' : 'SEM_DESTINATARIO',
          de: `${conta.nomeRemetente} <${conta.endereco}>`,
          para: corta(d.para.join(', '), 600),
          assunto: corta(d.assunto, 300),
          texto: corta(d.texto, MAX_TEXTO),
          idMensagem: `<${randomUUID()}@${dominio}>`,
          emRespostaA: d.respostaDe?.idMensagem ?? null,
          referencias: referencias.join(' ') || null,
          respostaDeId: d.respostaDe?.id ?? null,
          erro: d.para.length ? null : 'Cliente sem e-mail cadastrado',
          usuarioId: autor.id,
        })
        .returning();
      if (!d.para.length) await this.auditoria.registrar(tx, autor, 'ENVIAR', 'mensagem', m.id, null, { status: m.status, assunto: m.assunto });
      return { conta, m, referencias };
    });
    const { conta, m, referencias } = preparo;
    if (m.status === 'SEM_DESTINATARIO') return m;

    let resultado: { status: 'ENVIADA' | 'ERRO'; erro: string | null };
    try {
      await this.transporte.enviar(this.acesso(conta), {
        de: { nome: conta.nomeRemetente, endereco: conta.endereco },
        para: d.para,
        assunto: d.assunto,
        texto: d.texto,
        html: d.html,
        idMensagem: m.idMensagem!,
        emRespostaA: m.emRespostaA,
        referencias,
        anexos: d.anexos,
      });
      resultado = { status: 'ENVIADA', erro: null };
    } catch (e: any) {
      this.log.warn(`Falha ao enviar e-mail ${m.id}: ${e.message}`);
      resultado = { status: 'ERRO', erro: corta(String(e.message ?? e), 1000) };
    }

    return this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const [depois] = await tx
        .update(mensagens)
        .set({ ...resultado, atualizadoEm: new Date() })
        .where(eq(mensagens.id, m.id))
        .returning();
      await this.auditoria.registrar(tx, autor, 'ENVIAR', 'mensagem', m.id, null, {
        para: depois.para,
        assunto: depois.assunto,
        status: depois.status,
        erro: depois.erro,
        lancamentoId: depois.lancamentoId,
      });
      return depois;
    });
  }

  /**
   * Guarda um e-mail recebido, se ele for resposta a uma conversa do ERP
   * (cabeçalhos In-Reply-To/References). Outros e-mails da caixa são ignorados.
   */
  async registrarRecebida(empresaId: string, bruto: Buffer | string): Promise<Mensagem | null> {
    const e = await simpleParser(bruto);
    const refs = [...ids(e.inReplyTo), ...ids(e.references as any)];
    if (!refs.length) return null;
    const idMensagem = ids(e.messageId)[0] ?? `<sem-id-${createHash('sha1').update(bruto).digest('hex')}@erp>`;
    const remetente = e.from?.value?.[0];
    const automatica = String(e.headers.get('auto-submitted') ?? 'no').toLowerCase() !== 'no';
    const texto = e.text ?? (typeof e.html === 'string' ? e.html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ').replace(/\s+\n/g, '\n') : '');

    return this.dbs.comEmpresa(empresaId, async (tx) => {
      const conta = await this.conta(tx);
      // Cópia de algo que a própria empresa mandou: não é resposta do cliente.
      if (conta && remetente?.address?.toLowerCase() === conta.endereco.toLowerCase()) return null;
      const [original] = await tx.select().from(mensagens).where(inArray(mensagens.idMensagem, refs)).orderBy(desc(mensagens.criadoEm)).limit(1);
      if (!original) return null;
      const [m] = await tx
        .insert(mensagens)
        .values({
          empresaId,
          pessoaId: original.pessoaId,
          lancamentoId: original.lancamentoId,
          cobrancaId: original.cobrancaId,
          canal: 'EMAIL',
          direcao: 'ENTRADA',
          status: 'RECEBIDA',
          de: corta(remetente ? (remetente.name ? `${remetente.name} <${remetente.address}>` : remetente.address) : null, 300),
          para: corta((Array.isArray(e.to) ? e.to : e.to ? [e.to] : []).flatMap((x) => x.value.map((v) => v.address)).join(', '), 600),
          assunto: corta(e.subject ?? '(sem assunto)', 300),
          texto: corta(texto.trim(), MAX_TEXTO),
          idMensagem,
          emRespostaA: ids(e.inReplyTo)[0] ?? null,
          referencias: corta(refs.join(' '), 10_000),
          respostaDeId: original.id,
          // Resposta automática (férias, "recebido"): guarda, mas não dispara aviso.
          // criado_em = quando chegou ao ERP (a data do cabeçalho vem do relógio do cliente).
          lidaEm: automatica ? new Date() : null,
        })
        .onConflictDoNothing()
        .returning();
      if (!m) return null; // já registrada antes
      await this.auditoria.registrar(tx, { id: null, empresaId }, 'RECEBER', 'mensagem', m.id, null, { de: m.de, assunto: m.assunto, pessoaId: m.pessoaId });
      return m;
    });
  }

  /** Lê a caixa de entrada da empresa atrás de respostas novas. */
  async sincronizar(empresaId: string): Promise<{ lidas: number; registradas: number; erro?: string }> {
    const conta = await this.dbs.comEmpresa(empresaId, (tx) => this.conta(tx));
    if (!conta?.imapHost) return { lidas: 0, registradas: 0 };
    let leitura;
    try {
      leitura = await this.transporte.lerNovas(this.acesso(conta), {
        ultimoUid: conta.imapUltimoUid,
        uidValidity: conta.imapUidValidity,
        desde: conta.criadoEm,
      });
    } catch (e: any) {
      const erro = corta(String(e.message ?? e), 1000)!;
      await this.dbs.comEmpresa(empresaId, (tx) => tx.update(contasEmail).set({ ultimoErro: erro, ultimaLeituraEm: new Date() }).where(eq(contasEmail.id, conta.id)));
      this.log.warn(`Empresa ${empresaId}: não consegui ler a caixa de entrada: ${erro}`);
      return { lidas: 0, registradas: 0, erro };
    }
    let registradas = 0;
    for (const bruto of leitura.mensagens) {
      try {
        if (await this.registrarRecebida(empresaId, bruto)) registradas++;
      } catch (e: any) {
        this.log.warn(`Empresa ${empresaId}: e-mail recebido ilegível: ${e.message}`);
      }
    }
    await this.dbs.comEmpresa(empresaId, (tx) =>
      tx
        .update(contasEmail)
        .set({ imapUltimoUid: leitura.posicao.ultimoUid, imapUidValidity: leitura.posicao.uidValidity, ultimaLeituraEm: new Date(), ultimoErro: null })
        .where(eq(contasEmail.id, conta.id)),
    );
    return { lidas: leitura.mensagens.length, registradas };
  }
}
