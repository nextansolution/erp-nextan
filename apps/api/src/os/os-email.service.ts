import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { and, asc, eq, inArray, or } from 'drizzle-orm';
import QRCode from 'qrcode';
import type { UsuarioLogado } from '../common/auth';
import { DbService } from '../db/db.service';
import { cobrancas, empresas, lancamentos, meiosPagamento, notasServico, osAnexos, pessoas } from '../db/schema';
import type { Anexo } from '../email/transporte';
import { dadosDanfse } from '../nfse/danfse';
import { nomePdfNfse, pdfDaNfse } from '../nfse/danfse-pdf';
import { urlConsultaPublica } from '../nfse/nfse.service';
import { EmailService, listaDeEmails } from '../email/email.service';
import { pixDaEmpresa } from '../pagamento/pix.controller';
import { anexoLogo, logoDaEmpresa } from '../empresa/logo';
import { BoletoNoEmail, emailDaOs, EmpresaOs, mensagemPadraoOs, NotaNoEmail, nomeDocOs, nomePdfOs, OsDoc, pdfDaOs, PixOs, reais, valorPixNaHora } from './os-documento';
import { OsService } from './os.service';

const dataBr = (d: string) => d.split('-').reverse().join('/');
/** Maior PDF de boleto que o ERP baixa do banco para anexar. */
const MAX_PDF_BOLETO = 5 * 1024 * 1024;

/** Um documento que pode ir no e-mail da OS; o usuário marca quais vão. */
export interface DocumentoOs {
  /** `os`, `boleto:<cobrança>`, `nfse:<nota>` ou `foto:<anexo>`. */
  id: string;
  tipo: 'OS' | 'BOLETO' | 'NFSE' | 'FOTO';
  nome: string;
  detalhe: string;
  /** Já vem marcado na tela. */
  marcado: boolean;
}

type Cobranca = typeof cobrancas.$inferSelect & { parcela: number | null; totalParcelas: number | null };
type Nota = typeof notasServico.$inferSelect;
type Foto = Pick<typeof osAnexos.$inferSelect, 'id' | 'nome' | 'tipoConteudo' | 'tamanho'>;

/** PDF da OS e o e-mail dela para o cliente (HTML + documentos escolhidos), sempre revisado pelo usuário antes de sair. */
@Injectable()
export class OsEmailService {
  private readonly log = new Logger('OsEmail');

  constructor(
    private readonly dbs: DbService,
    private readonly os: OsService,
    private readonly email: EmailService,
  ) {}

  /** Tudo o que o documento precisa: a OS, a empresa, o e-mail do cliente e o Pix na hora (se houver chave Pix). */
  private dados(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const os = (await this.os.carregar(tx, id)) as unknown as OsDoc & { meioPagamentoId: string | null; cliente: { id: string } };
      const [e] = await tx.select().from(empresas);
      const [p] = await tx.select({ email: pessoas.email, emailCobranca: pessoas.emailCobranca }).from(pessoas).where(eq(pessoas.id, os.cliente.id));
      const [meio] = os.meioPagamentoId ? await tx.select().from(meiosPagamento).where(eq(meiosPagamento.id, os.meioPagamentoId)) : [];
      const valor = os.status === 'CANCELADA' ? 0 : valorPixNaHora(meio, Number(os.total));
      const codigo = valor > 0 ? await pixDaEmpresa(tx, { valor, txid: `OS${os.numero}` }) : null;
      const pix: PixOs | null = codigo ? { valor, codigo: codigo.codigo, entrada: (meio?.dias.length ?? 1) > 1 } : null;
      const logo = await logoDaEmpresa(tx);
      const desligados = new Set(e.modulosDesligados ?? []);

      // Boletos emitidos (e ainda não pagos) das contas a receber geradas no faturamento desta OS.
      const lancs = await tx
        .select({ id: lancamentos.id })
        .from(lancamentos)
        .where(and(eq(lancamentos.origem, 'OS'), eq(lancamentos.origemId, id)));
      const idsLanc = lancs.map((l) => l.id);
      const boletos: Cobranca[] =
        idsLanc.length && !desligados.has('financeiro')
          ? (
              await tx
                .select({ c: cobrancas, parcela: lancamentos.parcela, totalParcelas: lancamentos.totalParcelas })
                .from(cobrancas)
                .innerJoin(lancamentos, eq(lancamentos.id, cobrancas.lancamentoId))
                .where(and(inArray(cobrancas.lancamentoId, idsLanc), eq(cobrancas.status, 'EMITIDA')))
                .orderBy(asc(cobrancas.vencimento))
            ).map((r) => ({ ...r.c, parcela: r.parcela, totalParcelas: r.totalParcelas }))
          : [];
      // NFS-e autorizadas: emitidas pela OS ou pelas contas a receber dela.
      const notas: Nota[] = desligados.has('nfse')
        ? []
        : await tx
            .select()
            .from(notasServico)
            .where(and(eq(notasServico.status, 'EMITIDA'), idsLanc.length ? or(eq(notasServico.osId, id), inArray(notasServico.lancamentoId, idsLanc)) : eq(notasServico.osId, id)))
            .orderBy(asc(notasServico.criadoEm));
      const fotos: Foto[] = await tx
        .select({ id: osAnexos.id, nome: osAnexos.nome, tipoConteudo: osAnexos.tipoConteudo, tamanho: osAnexos.tamanho })
        .from(osAnexos)
        .where(eq(osAnexos.osId, id))
        .orderBy(asc(osAnexos.criadoEm));
      return { os, empresa: e as unknown as EmpresaOs, pix, logo, emailCliente: p?.email || p?.emailCobranca || '', boletos, notas: notas.filter((n) => n.xmlNfse), fotos };
    });
  }

  /** Lista do que pode ir no e-mail: a OS, os boletos, as notas e as fotos. Fotos começam desmarcadas (podem ser internas). */
  private documentos(d: { os: OsDoc; boletos: Cobranca[]; notas: Nota[]; fotos: Foto[] }): DocumentoOs[] {
    return [
      { id: 'os', tipo: 'OS', nome: `${nomeDocOs(d.os)} nº ${d.os.numero}`, detalhe: `PDF (${nomePdfOs(d.os.numero, d.os.orcamento)})`, marcado: true },
      ...d.boletos.map((c): DocumentoOs => ({
        id: `boleto:${c.id}`,
        tipo: 'BOLETO',
        nome: `Boleto${c.totalParcelas && c.totalParcelas > 1 ? ` ${c.parcela}/${c.totalParcelas}` : ''} de ${reais(c.valor)}`,
        detalhe: `Vence em ${dataBr(c.vencimento)}${c.pixCopiaCola ? ' · com Pix' : ''}${c.urlPdf ? ' · PDF do banco' : ''}`,
        marcado: true,
      })),
      ...d.notas.map((n): DocumentoOs => ({
        id: `nfse:${n.id}`,
        tipo: 'NFSE',
        nome: `Nota fiscal de serviço (NFS-e) nº ${n.numero ?? '-'}`,
        detalhe: `PDF (DANFSe) e XML${n.ambiente !== 'producao' ? ' · ambiente de testes' : ''}`,
        marcado: true,
      })),
      ...d.fotos.map((f): DocumentoOs => ({ id: `foto:${f.id}`, tipo: 'FOTO', nome: `Foto: ${f.nome}`, detalhe: `${Math.max(1, Math.round(f.tamanho / 1024))} KB`, marcado: false })),
    ];
  }

  async pdf(u: UsuarioLogado, id: string) {
    const { os, empresa, pix, logo } = await this.dados(u, id);
    return { nome: nomePdfOs(os.numero, os.orcamento), conteudo: await pdfDaOs(os, empresa, pix, logo) };
  }

  /** Rascunho para a tela: destinatário, assunto e mensagem sugeridos. */
  async rascunho(u: UsuarioLogado, id: string) {
    const dados = await this.dados(u, id);
    const { os, empresa, emailCliente } = dados;
    return {
      para: emailCliente,
      assunto: `${nomeDocOs(os)} nº ${os.numero} - ${empresa.nomeFantasia || empresa.razaoSocial}`,
      mensagem: mensagemPadraoOs(os),
      anexo: nomePdfOs(os.numero, os.orcamento),
      documentos: this.documentos(dados),
    };
  }

  /**
   * Envia pela caixa da empresa: mensagem do usuário + resumo da OS em HTML + os documentos marcados
   * (`documentos` vazio ou ausente = só o PDF da OS, como antes).
   */
  async enviar(u: UsuarioLogado, id: string, d: { para: string; assunto: string; mensagem: string; documentos?: string[] }) {
    const dados = await this.dados(u, id);
    const { os, empresa, pix, logo } = dados;
    const para = listaDeEmails(d.para);
    if (!para.length) throw new BadRequestException('Informe o e-mail do cliente');
    const escolhidos = new Set(d.documentos ?? ['os']);
    const validos = new Set(this.documentos(dados).map((x) => x.id));
    for (const x of escolhidos) if (!validos.has(x)) throw new BadRequestException('Um dos documentos escolhidos não pertence a esta OS (ou já foi pago/cancelado). Abra o envio de novo.');

    const anexos: Anexo[] = [];
    const boletos: BoletoNoEmail[] = [];
    const notas: NotaNoEmail[] = [];
    if (escolhidos.has('os')) anexos.push({ nome: nomePdfOs(os.numero, os.orcamento), conteudo: await pdfDaOs(os, empresa, pix, logo), tipo: 'application/pdf' });
    for (const c of dados.boletos.filter((c) => escolhidos.has(`boleto:${c.id}`))) {
      const k = boletos.length + 1;
      const cidQr = c.pixCopiaCola ? `pix-boleto-${k}@erp` : null;
      if (cidQr) anexos.push({ nome: `pix-boleto-${k}.png`, conteudo: await QRCode.toBuffer(c.pixCopiaCola!, { type: 'png', margin: 1, width: 240, errorCorrectionLevel: 'M' }), tipo: 'image/png', cid: cidQr });
      const pdf = c.urlPdf ? await this.baixarPdfBoleto(c.urlPdf) : null;
      if (pdf) anexos.push({ nome: `Boleto-${c.vencimento}${c.totalParcelas && c.totalParcelas > 1 ? `-parcela-${c.parcela}` : ''}.pdf`, conteudo: pdf, tipo: 'application/pdf' });
      boletos.push({
        valor: c.valor,
        vencimento: c.vencimento,
        parcela: c.totalParcelas && c.totalParcelas > 1 ? `parcela ${c.parcela} de ${c.totalParcelas}` : null,
        linhaDigitavel: c.linhaDigitavel,
        pixCopiaCola: c.pixCopiaCola,
        urlPdf: c.urlPdf,
        cidQr,
      });
    }
    for (const n of dados.notas.filter((n) => escolhidos.has(`nfse:${n.id}`))) {
      anexos.push({ nome: nomePdfNfse(n.numero), conteudo: await pdfDaNfse(dadosDanfse(n.xmlNfse!), { logo }), tipo: 'application/pdf' });
      anexos.push({ nome: `NFSe-${n.numero}-${n.chaveAcesso}.xml`, conteudo: n.xmlNfse!, tipo: 'application/xml' });
      notas.push({ numero: n.numero, teste: n.ambiente !== 'producao', url: n.ambiente === 'producao' && n.chaveAcesso ? urlConsultaPublica(n.chaveAcesso) : null });
    }
    const idsFotos = dados.fotos.filter((f) => escolhidos.has(`foto:${f.id}`)).map((f) => f.id);
    if (idsFotos.length) {
      const fotos = await this.dbs.comEmpresa(u.empresaId, (tx) => tx.select().from(osAnexos).where(inArray(osAnexos.id, idsFotos)).orderBy(asc(osAnexos.criadoEm)));
      for (const f of fotos) anexos.push({ nome: f.nome, conteudo: f.conteudo, tipo: f.tipoConteudo });
    }

    const nomes = anexos.filter((a) => !a.cid).map((a) => a.nome);
    const { texto, html } = emailDaOs(os, empresa, pix, d.mensagem, !!logo, { anexos: nomes, boletos, notas });
    return this.email.enviar(u, {
      pessoaId: os.cliente.id,
      osId: id,
      para,
      assunto: d.assunto,
      texto,
      html,
      manual: true,
      anexos: [...anexos, ...(logo ? [anexoLogo(logo)] : [])],
    });
  }

  /** Baixa o PDF do boleto no banco para anexar; se não der, o e-mail leva só o link. */
  private async baixarPdfBoleto(url: string): Promise<Buffer | null> {
    if (!/^https:\/\//i.test(url)) return null;
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!r.ok || !/pdf/i.test(r.headers.get('content-type') ?? '')) return null;
      const b = Buffer.from(await r.arrayBuffer());
      return b.length <= MAX_PDF_BOLETO && b.subarray(0, 5).toString() === '%PDF-' ? b : null;
    } catch (e: any) {
      this.log.warn(`PDF do boleto não baixado (${e.message}); vai só o link`);
      return null;
    }
  }
}
