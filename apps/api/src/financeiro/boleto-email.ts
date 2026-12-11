import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { cobrancas, empresas, lancamentos, notasServico, pessoas } from '../db/schema';
import { urlConsultaPublica } from '../nfse/nfse.service';
import { EmailService, listaDeEmails, Mensagem } from '../email/email.service';
import { anexoLogo, CID_LOGO, logoDaEmpresa } from '../empresa/logo';

type Autor = { id: string | null; empresaId: string };

// toLocaleString põe espaço não separável depois do "R$": troca por espaço comum (assunto do e-mail).
const reais = (v: string) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' ');
const dataBr = (d: string) => d.split('-').reverse().join('/');
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Texto da NFS-e no e-mail. Nota de testes (produção restrita) avisa que não vale. */
function linhasNota(nf: typeof notasServico.$inferSelect): string[] {
  const teste = nf.ambiente !== 'producao';
  return [
    `Nota fiscal de serviço (NFS-e) nº ${nf.numero ?? '-'}${teste ? ' (ambiente de testes, sem valor fiscal)' : ''}`,
    `Chave de acesso: ${nf.chaveAcesso}`,
    ...(teste ? [] : [`Consulte a nota em: ${urlConsultaPublica(nf.chaveAcesso!)}`]),
  ];
}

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
      // NFS-e da mesma parcela, se já foi autorizada: o número e a chave vão no e-mail.
      const [nf] = await tx
        .select()
        .from(notasServico)
        .where(and(eq(notasServico.lancamentoId, l.id), eq(notasServico.status, 'EMITIDA')))
        .orderBy(desc(notasServico.criadoEm))
        .limit(1);
      const logo = await logoDaEmpresa(tx);
      return { c, l, p, e, nf, logo };
    });
    if (!dados) return null;
    const { c, l, p, e, nf, logo } = dados;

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
      ...(nf ? ['', ...linhasNota(nf)] : []),
      '',
      'Se o pagamento já foi feito, por favor desconsidere esta mensagem.',
      'Qualquer dúvida, é só responder este e-mail.',
      '',
      empresa,
    ];

    const bloco = (titulo: string, valor: string) =>
      `<p style="margin:16px 0 4px;color:#555">${esc(titulo)}</p><div style="font-family:monospace;font-size:14px;background:#f4f4f5;padding:10px;border-radius:6px;word-break:break-all">${esc(valor)}</div>`;
    const html = `<div style="font-family:Arial,sans-serif;color:#18181b;max-width:560px">
${logo ? `<p style="margin:0 0 16px"><img src="cid:${CID_LOGO}" alt="${esc(empresa)}" height="40" style="display:block;border:0;height:40px;width:auto;max-width:240px"></p>` : ''}
<p>Olá, ${esc(cliente)}.</p>
<p>Segue a cobrança referente a: <b>${esc(l.descricao)}</b>.</p>
<table style="border-collapse:collapse;margin:12px 0"><tr><td style="padding:4px 16px 4px 0;color:#555">Valor</td><td style="font-size:18px"><b>${esc(reais(c.valor))}</b></td></tr>
<tr><td style="padding:4px 16px 4px 0;color:#555">Vencimento</td><td><b>${esc(dataBr(c.vencimento))}</b></td></tr></table>
${c.linhaDigitavel ? bloco('Linha digitável do boleto', c.linhaDigitavel) : ''}
${c.pixCopiaCola ? bloco('Pix copia e cola', c.pixCopiaCola) : ''}
${nf ? `<p style="margin:16px 0 4px;color:#555">${linhasNota(nf).map(esc).join('<br>')}</p>` : ''}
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
      // XML da NFS-e da mesma parcela, quando já autorizada.
      anexos: [
        ...(nf?.xmlNfse ? [{ nome: `NFSe-${nf.numero}-${nf.chaveAcesso}.xml`, conteudo: nf.xmlNfse, tipo: 'application/xml' }] : []),
        ...(logo ? [anexoLogo(logo)] : []),
      ],
    });
  }
}
