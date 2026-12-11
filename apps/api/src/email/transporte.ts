import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';

/** Dados de acesso à caixa de e-mail da empresa, já com a senha decifrada. */
export interface AcessoEmail {
  endereco: string;
  usuario: string;
  senha: string;
  smtpHost: string;
  smtpPorta: number;
  smtpSeguro: boolean;
  imapHost: string | null;
  imapPorta: number;
  imapSeguro: boolean;
  pastaEntrada: string;
  pastaEnviados: string | null;
}

export interface MensagemParaEnviar {
  de: { nome: string; endereco: string };
  para: string[];
  assunto: string;
  texto: string;
  html?: string;
  /** Já com os sinais < >. */
  idMensagem: string;
  emRespostaA?: string | null;
  referencias?: string[];
  /** Arquivos anexados (ex.: XML da NFS-e). */
  anexos?: Anexo[];
  /** Para onde vai a resposta do cliente (ex.: caixa do usuário + caixa geral, que o ERP lê). */
  responderPara?: string[];
  /** Pede ao programa do cliente a confirmação de leitura, mandada para este endereço. */
  confirmacaoLeituraPara?: string | null;
}

export interface Anexo {
  nome: string;
  conteudo: string | Buffer;
  tipo?: string;
  /** Imagem dentro do corpo do e-mail (<img src="cid:...">), em vez de anexo solto. */
  cid?: string;
}

/** Onde parou a leitura da caixa de entrada. */
export interface PosicaoLeitura {
  ultimoUid: number | null;
  uidValidity: number | null;
  /** Na primeira leitura, só pega o que chegou a partir daqui. */
  desde: Date;
}

export interface ResultadoLeitura {
  mensagens: Buffer[];
  posicao: { ultimoUid: number; uidValidity: number };
}

/**
 * Como o ERP fala com o servidor de e-mail. A versão real usa SMTP + IMAP da
 * hospedagem; a simulada (EMAIL_SIMULADO=true) guarda tudo em memória para testes.
 */
export abstract class TransporteEmail {
  abstract enviar(acesso: AcessoEmail, m: MensagemParaEnviar): Promise<void>;
  abstract lerNovas(acesso: AcessoEmail, posicao: PosicaoLeitura): Promise<ResultadoLeitura>;
  abstract testar(acesso: AcessoEmail): Promise<{ smtp: string; imap: string }>;
}

/** Monta o e-mail no formato bruto (RFC 822): o mesmo texto vai pelo SMTP e para a pasta Enviados. */
export async function montarBruto(m: MensagemParaEnviar): Promise<Buffer> {
  return new MailComposer({
    from: { name: m.de.nome, address: m.de.endereco },
    to: m.para,
    subject: m.assunto,
    text: m.texto,
    html: m.html,
    messageId: m.idMensagem,
    inReplyTo: m.emRespostaA ?? undefined,
    references: m.referencias?.length ? m.referencias : undefined,
    replyTo: m.responderPara?.length ? m.responderPara : undefined,
    headers: m.confirmacaoLeituraPara ? { 'Disposition-Notification-To': m.confirmacaoLeituraPara } : undefined,
    attachments: m.anexos?.map((a) => ({ filename: a.nome, content: a.conteudo, contentType: a.tipo, ...(a.cid ? { cid: a.cid, contentDisposition: 'inline' as const } : {}) })),
    date: new Date(),
  })
    .compile()
    .build();
}

const MAX_POR_LEITURA = 200;

export class TransporteReal extends TransporteEmail {
  private smtp(a: AcessoEmail) {
    return nodemailer.createTransport({
      host: a.smtpHost,
      port: a.smtpPorta,
      secure: a.smtpSeguro,
      auth: { user: a.usuario, pass: a.senha },
      connectionTimeout: 20_000,
      greetingTimeout: 20_000,
      socketTimeout: 60_000,
    });
  }

  private imap(a: AcessoEmail) {
    if (!a.imapHost) throw new Error('Servidor IMAP não configurado');
    return new ImapFlow({
      host: a.imapHost,
      port: a.imapPorta,
      secure: a.imapSeguro,
      auth: { user: a.usuario, pass: a.senha },
      logger: false,
      connectionTimeout: 20_000,
    });
  }

  async enviar(a: AcessoEmail, m: MensagemParaEnviar) {
    const bruto = await montarBruto(m);
    const t = this.smtp(a);
    try {
      await t.sendMail({ envelope: { from: m.de.endereco, to: m.para }, raw: bruto });
    } finally {
      t.close();
    }
    // Cópia na pasta Enviados, para aparecer no programa de e-mail da empresa. Falhar aqui não desfaz o envio.
    if (a.pastaEnviados && a.imapHost) {
      const c = this.imap(a);
      try {
        await c.connect();
        await c.append(a.pastaEnviados, bruto, ['\\Seen']);
      } catch {
        /* ignora: o e-mail já foi entregue */
      } finally {
        await c.logout().catch(() => undefined);
      }
    }
  }

  async lerNovas(a: AcessoEmail, p: PosicaoLeitura): Promise<ResultadoLeitura> {
    const c = this.imap(a);
    await c.connect();
    try {
      const trava = await c.getMailboxLock(a.pastaEntrada, { readOnly: true });
      try {
        const caixa = c.mailbox as any;
        const uidValidity = Number(caixa.uidValidity);
        const continuar = p.ultimoUid != null && p.uidValidity === uidValidity;
        // Primeira leitura (ou a caixa foi recriada): busca por data em vez de por UID.
        const uids: number[] = continuar
          ? ((await c.search({ uid: `${p.ultimoUid! + 1}:*` }, { uid: true })) || []).filter((u) => u > p.ultimoUid!)
          : (await c.search({ since: p.desde }, { uid: true })) || [];
        uids.sort((x, y) => x - y);
        const lote = uids.slice(0, MAX_POR_LEITURA);
        const mensagens: Buffer[] = [];
        if (lote.length) {
          for await (const msg of c.fetch(lote.join(','), { uid: true, source: true }, { uid: true })) {
            if (msg.source) mensagens.push(msg.source);
          }
        }
        const ultimoUid = lote.length ? lote[lote.length - 1] : continuar ? p.ultimoUid! : Math.max(0, Number(caixa.uidNext ?? 1) - 1);
        return { mensagens, posicao: { ultimoUid, uidValidity } };
      } finally {
        trava.release();
      }
    } finally {
      await c.logout().catch(() => undefined);
    }
  }

  async testar(a: AcessoEmail) {
    const resultado = { smtp: 'ok', imap: 'não configurado' };
    const t = this.smtp(a);
    try {
      await t.verify();
    } catch (e: any) {
      resultado.smtp = `falhou: ${e.message}`;
    } finally {
      t.close();
    }
    if (a.imapHost) {
      const c = this.imap(a);
      try {
        await c.connect();
        const pastas = (await c.list()).map((x) => x.path);
        resultado.imap = 'ok';
        if (!pastas.includes(a.pastaEntrada)) resultado.imap = `pasta "${a.pastaEntrada}" não existe`;
        else if (a.pastaEnviados && !pastas.includes(a.pastaEnviados))
          resultado.imap = `pasta "${a.pastaEnviados}" não existe. Pastas: ${pastas.join(', ')}`;
      } catch (e: any) {
        resultado.imap = `falhou: ${e.message}`;
      } finally {
        await c.logout().catch(() => undefined);
      }
    }
    return resultado;
  }
}

/** Para desenvolvimento e testes: nada sai do computador. */
export class TransporteSimulado extends TransporteEmail {
  /** E-mails "enviados", no formato bruto, mais os dados usados. */
  readonly enviados: { mensagem: MensagemParaEnviar; bruto: Buffer }[] = [];
  /** Coloque aqui e-mails brutos para simular a chegada de respostas. */
  readonly caixaDeEntrada: Buffer[] = [];
  /** Se preenchido, o próximo envio falha com esta mensagem. */
  falharProximo: string | null = null;

  async enviar(_a: AcessoEmail, m: MensagemParaEnviar) {
    if (this.falharProximo) {
      const erro = this.falharProximo;
      this.falharProximo = null;
      throw new Error(erro);
    }
    this.enviados.push({ mensagem: m, bruto: await montarBruto(m) });
    if (this.enviados.length > 500) this.enviados.shift();
  }

  async lerNovas(_a: AcessoEmail, p: PosicaoLeitura): Promise<ResultadoLeitura> {
    const inicio = p.ultimoUid ?? 0;
    return { mensagens: this.caixaDeEntrada.slice(inicio), posicao: { ultimoUid: this.caixaDeEntrada.length, uidValidity: 1 } };
  }

  async testar() {
    return { smtp: 'ok (simulado)', imap: 'ok (simulado)' };
  }
}
