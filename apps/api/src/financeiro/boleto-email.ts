import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { cobrancas, empresas, lancamentos, pessoas } from '../db/schema';
import { EmailService, listaDeEmails, Mensagem } from '../email/email.service';

type Autor = { id: string | null; empresaId: string };

// toLocaleString põe espaço não separável depois do "R$": troca por espaço comum (assunto do e-mail).
const reais = (v: string) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' ');
const dataBr = (d: string) => d.split('-').reverse().join('/');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Monta e envia o e-mail com o boleto/Pix de uma cobrança. */
@Injectable()
export class BoletoEmailService {
  private readonly log = new Logger('BoletoEmail');

  constructor(
    private readonly dbs: DbService,
    private readonly email: EmailService,
  ) {}

  /**
   * `automatico`: chamado logo após a emissão. Respeita a configuração da empresa
   * (envio automático ligado) e nunca lança erro, para não atrapalhar a emissão.
   */
  async enviar(autor: Autor, cobrancaId: string, opcoes: { para?: string[]; automatico?: boolean } = {}): Promise<Mensagem | null> {
    try {
      return await this.enviarOuFalhar(autor, cobrancaId, opcoes);
    } catch (e: any) {
      if (!opcoes.automatico) throw e;
      this.log.warn(`Cobrança ${cobrancaId}: boleto não enviado por e-mail: ${e.message}`);
      return null;
    }
  }

  private async enviarOuFalhar(autor: Autor, cobrancaId: string, opcoes: { para?: string[]; automatico?: boolean }) {
    const dados = await this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      const conta = await this.email.conta(tx);
      if (opcoes.automatico && !conta?.enviarBoletoAutomatico) return null;
      const [c] = await tx.select().from(cobrancas).where(eq(cobrancas.id, cobrancaId));
      if (!c) throw new NotFoundException('Cobrança não encontrada');
      if (c.status !== 'EMITIDA') throw new BadRequestException('Só é possível enviar boletos emitidos e ainda não pagos');
      const [l] = await tx.select().from(lancamentos).where(eq(lancamentos.id, c.lancamentoId));
      const [p] = await tx.select().from(pessoas).where(eq(pessoas.id, l.pessoaId));
      const [e] = await tx.select().from(empresas).where(eq(empresas.id, autor.empresaId));
      return { c, l, p, e };
    });
    if (!dados) return null;
    const { c, l, p, e } = dados;

    const empresa = e.nomeFantasia || e.razaoSocial;
    const cliente = p.nomeFantasia || p.nome;
    const para = opcoes.para?.length ? opcoes.para : listaDeEmails(p.emailCobranca || p.email);
    const assunto = `${empresa}: boleto de ${reais(c.valor)} com vencimento em ${dataBr(c.vencimento)}`;

    const linhas = [
      `Olá, ${cliente}.`,
      '',
      `Segue a cobrança referente a: ${l.descricao}.`,
      '',
      `Valor: ${reais(c.valor)}`,
      `Vencimento: ${dataBr(c.vencimento)}`,
      ...(c.linhaDigitavel ? ['', 'Linha digitável do boleto:', c.linhaDigitavel] : []),
      ...(c.pixCopiaCola ? ['', 'Pix copia e cola:', c.pixCopiaCola] : []),
      ...(c.urlPdf ? ['', `Boleto em PDF: ${c.urlPdf}`] : []),
      '',
      'Se o pagamento já foi feito, por favor desconsidere esta mensagem.',
      'Qualquer dúvida, é só responder este e-mail.',
      '',
      empresa,
    ];

    const bloco = (titulo: string, valor: string) =>
      `<p style="margin:16px 0 4px;color:#555">${esc(titulo)}</p><div style="font-family:monospace;font-size:14px;background:#f4f4f5;padding:10px;border-radius:6px;word-break:break-all">${esc(valor)}</div>`;
    const html = `<div style="font-family:Arial,sans-serif;color:#18181b;max-width:560px">
<p>Olá, ${esc(cliente)}.</p>
<p>Segue a cobrança referente a: <b>${esc(l.descricao)}</b>.</p>
<table style="border-collapse:collapse;margin:12px 0"><tr><td style="padding:4px 16px 4px 0;color:#555">Valor</td><td style="font-size:18px"><b>${esc(reais(c.valor))}</b></td></tr>
<tr><td style="padding:4px 16px 4px 0;color:#555">Vencimento</td><td><b>${esc(dataBr(c.vencimento))}</b></td></tr></table>
${c.linhaDigitavel ? bloco('Linha digitável do boleto', c.linhaDigitavel) : ''}
${c.pixCopiaCola ? bloco('Pix copia e cola', c.pixCopiaCola) : ''}
${c.urlPdf ? `<p style="margin-top:16px"><a href="${esc(c.urlPdf)}" style="background:#18181b;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Abrir boleto em PDF</a></p>` : ''}
<p style="margin-top:24px;color:#555">Se o pagamento já foi feito, por favor desconsidere esta mensagem.<br>Qualquer dúvida, é só responder este e-mail.</p>
<p>${esc(empresa)}</p></div>`;

    return this.email.enviar(autor, {
      pessoaId: p.id,
      lancamentoId: l.id,
      cobrancaId: c.id,
      para,
      assunto,
      texto: linhas.join('\n'),
      html,
    });
  }
}
