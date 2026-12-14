import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { DbService } from '../db/db.service';
import { cobrancas, empresas, lancamentos, notasServico, pessoas } from '../db/schema';
import { urlConsultaPublica } from '../nfse/nfse.service';
import { EmailService, listaDeEmails, Mensagem } from '../email/email.service';
import QRCode from 'qrcode';
import { anexoLogo, logoDaEmpresa } from '../empresa/logo';
import { cabecalhoLogo, CINZA, documento, esc, reais, ROXO, telefone, TEXTO } from '../os/os-documento';

type Autor = { id: string | null; empresaId: string };

const dataBr = (d: string) => d.split('-').reverse().join('/');

/** Identificador do QR code do Pix dentro do e-mail. */
export const CID_QR_PIX = 'pix-qrcode@erp';

/** Texto da NFS-e no e-mail. Nota de testes (produção restrita) avisa que não vale. */
function linhasNota(nf: typeof notasServico.$inferSelect): string[] {
  const teste = nf.ambiente !== 'producao';
  return [
    `Nota fiscal de serviço (NFS-e) nº ${nf.numero ?? '-'}${teste ? ' (ambiente de testes, sem valor fiscal)' : ''}`,
    `Chave de acesso: ${nf.chaveAcesso}`,
    ...(teste ? [] : [`Consulte a nota em: ${urlConsultaPublica(nf.chaveAcesso!)}`]),
  ];
}

export interface BoletoEmail {
  empresa: { nome: string; razaoSocial: string; cnpj: string | null; telefone: string | null };
  cliente: string;
  descricao: string;
  valor: string;
  /** AAAA-MM-DD */
  vencimento: string;
  linhaDigitavel: string | null;
  pixCopiaCola: string | null;
  urlPdf: string | null;
  nota: { linhas: string[]; teste: boolean; url: string | null } | null;
  temLogo: boolean;
}

/**
 * Corpo do e-mail do boleto: texto (para quem não lê HTML) e HTML no mesmo desenho do e-mail da OS
 * (faixa roxa, cartão branco, rodapé com os dados da empresa). Tabelas e estilos na linha porque o
 * Outlook ignora quase todo o resto; o botão é uma célula colorida pelo mesmo motivo.
 */
export function emailDoBoleto(d: BoletoEmail) {
  const venc = dataBr(d.vencimento);
  const texto = [
    `Olá, ${d.cliente}.`,
    '',
    `Segue a cobrança referente a: ${d.descricao}.`,
    '',
    `Valor: ${reais(d.valor)}`,
    `Vencimento: ${venc}`,
    ...(d.linhaDigitavel ? ['', 'Linha digitável do boleto:', d.linhaDigitavel] : []),
    ...(d.pixCopiaCola ? ['', 'Pix copia e cola:', d.pixCopiaCola] : []),
    ...(d.urlPdf ? ['', `Boleto em PDF: ${d.urlPdf}`] : []),
    ...(d.nota ? ['', ...d.nota.linhas] : []),
    '',
    'Se o pagamento já foi feito, por favor desconsidere esta mensagem.',
    'Qualquer dúvida, é só responder este e-mail.',
    '',
    d.empresa.nome,
  ].join('\n');

  const rotulo = (t: string) => `<div style="font-size:12px;color:${CINZA};text-transform:uppercase;letter-spacing:.3px;margin-bottom:6px">${esc(t)}</div>`;
  const codigo = (v: string) =>
    `<div style="font-family:Consolas,'Courier New',monospace;font-size:13px;background:#ffffff;border:1px solid #e2e8f0;padding:10px;border-radius:6px;word-break:break-all">${esc(v)}</div>`;
  const botao = (url: string, t: string) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 4px"><tr><td bgcolor="${ROXO}" style="background:${ROXO};border-radius:8px"><a href="${esc(url)}" style="display:inline-block;padding:12px 22px;color:#ffffff;font-weight:bold;text-decoration:none;font-size:15px">${esc(t)}</a></td></tr></table>`;

  const html = `<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;padding:0;background:#f4f2f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2f8;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Manrope,Arial,Helvetica,sans-serif;color:${TEXTO};font-size:15px;line-height:1.5">
${cabecalhoLogo(d.empresa.nome, d.temLogo)}
<tr><td bgcolor="${ROXO}" style="background:${ROXO};padding:20px 24px;color:#ffffff">
<div style="font-size:13px;color:#e9e3f3">${esc(d.empresa.nome)}</div>
<div style="font-size:22px;font-weight:bold;color:#ffffff">Boleto de ${esc(reais(d.valor))}</div>
<div style="font-size:13px;color:#e9e3f3">Vencimento em ${esc(venc)}</div>
</td></tr>
<tr><td style="padding:24px">
<p style="margin:0 0 12px">Olá, ${esc(d.cliente)}.</p>
<p style="margin:0 0 16px">Segue a cobrança referente a: <b>${esc(d.descricao)}</b>.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;background:#f4f2f8;border-radius:8px"><tr>
<td style="padding:14px 16px;width:50%">${rotulo('Valor')}<div style="font-size:22px;font-weight:bold;color:${ROXO}">${esc(reais(d.valor))}</div></td>
<td style="padding:14px 16px;width:50%">${rotulo('Vencimento')}<div style="font-size:22px;font-weight:bold">${esc(venc)}</div></td>
</tr></table>
${
  d.pixCopiaCola
    ? `<div style="margin:0 0 16px;padding:16px;border-radius:8px;background:#f4f2f8">
${rotulo('Pague com Pix')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="width:132px;vertical-align:top;padding-right:16px"><img src="cid:${CID_QR_PIX}" alt="QR code do Pix" width="120" height="120" style="display:block;border:0;width:120px;height:120px;background:#ffffff"></td>
<td style="vertical-align:top;font-size:13px;color:${CINZA}">Aponte a câmera do app do banco para o QR code ou copie o código abaixo (Pix copia e cola).</td>
</tr></table>
<div style="margin-top:10px">${codigo(d.pixCopiaCola)}</div>
</div>`
    : ''
}
${d.linhaDigitavel ? `<div style="margin:0 0 8px">${rotulo('Linha digitável do boleto')}${codigo(d.linhaDigitavel)}</div>` : ''}
${d.urlPdf ? botao(d.urlPdf, 'Abrir boleto em PDF') : ''}
${
  d.nota
    ? `<div style="margin-top:20px;padding:12px 16px;border:1px dashed ${ROXO};border-radius:8px;font-size:13px">
<b>📄 ${esc(d.nota.linhas[0])}</b><br><span style="color:${CINZA};word-break:break-all">${esc(d.nota.linhas[1])}</span>
${d.nota.url ? `<br><a href="${esc(d.nota.url)}" style="color:${ROXO}">Consultar a nota no portal do governo</a>` : ''}<br><span style="color:${CINZA}">O XML da nota vai anexado.</span>
</div>`
    : ''
}
<p style="margin:24px 0 0;color:${CINZA};font-size:14px">Se o pagamento já foi feito, por favor desconsidere esta mensagem.</p>
</td></tr>
<tr><td style="padding:16px 24px;background:#faf9fc;color:${CINZA};font-size:12px;border-top:1px solid #eeeeee">
${esc(d.empresa.razaoSocial)}${d.empresa.cnpj ? ` · CNPJ ${esc(documento(d.empresa.cnpj))}` : ''}${d.empresa.telefone ? ` · ${esc(telefone(d.empresa.telefone))}` : ''}<br>Para falar com a gente, é só responder este e-mail.
</td></tr>
</table></td></tr></table></body></html>`;

  return { texto, html };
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

    const { texto, html } = emailDoBoleto({
      empresa: { nome: empresa, razaoSocial: e.razaoSocial, cnpj: e.cnpj, telefone: e.telefone },
      cliente,
      descricao: l.descricao,
      valor: c.valor,
      vencimento: c.vencimento,
      linhaDigitavel: c.linhaDigitavel,
      pixCopiaCola: c.pixCopiaCola,
      urlPdf: c.urlPdf,
      nota: nf ? { linhas: linhasNota(nf), teste: nf.ambiente !== 'producao', url: nf.ambiente === 'producao' ? urlConsultaPublica(nf.chaveAcesso!) : null } : null,
      temLogo: !!logo,
    });
    // QR code do Pix como imagem embutida (cid): os programas de e-mail bloqueiam imagens "data:".
    const qr = c.pixCopiaCola ? await QRCode.toBuffer(c.pixCopiaCola, { type: 'png', margin: 1, width: 240, errorCorrectionLevel: 'M' }) : null;

    return this.email.enviar(autor, {
      pessoaId: p.id,
      lancamentoId: l.id,
      cobrancaId: c.id,
      para,
      assunto,
      texto,
      html,
      // XML da NFS-e da mesma parcela, quando já autorizada.
      anexos: [
        ...(nf?.xmlNfse ? [{ nome: `NFSe-${nf.numero}-${nf.chaveAcesso}.xml`, conteudo: nf.xmlNfse, tipo: 'application/xml' }] : []),
        ...(logo ? [anexoLogo(logo)] : []),
        ...(qr ? [{ nome: 'pix-qrcode.png', conteudo: qr, tipo: 'image/png', cid: CID_QR_PIX }] : []),
      ],
    });
  }
}
