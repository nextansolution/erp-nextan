import { BadRequestException, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import type { UsuarioLogado } from '../common/auth';
import { DbService } from '../db/db.service';
import { empresas, meiosPagamento, pessoas } from '../db/schema';
import { EmailService, listaDeEmails } from '../email/email.service';
import { pixDaEmpresa } from '../pagamento/pix.controller';
import { anexoLogo, logoDaEmpresa } from '../empresa/logo';
import { emailDaOs, EmpresaOs, mensagemPadraoOs, nomePdfOs, OsDoc, pdfDaOs, PixOs, valorPixNaHora } from './os-documento';
import { OsService } from './os.service';

/** PDF da OS e o e-mail dela para o cliente (HTML + PDF anexo), sempre revisado pelo usuário antes de sair. */
@Injectable()
export class OsEmailService {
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
      return { os, empresa: e as unknown as EmpresaOs, pix, logo, emailCliente: p?.email || p?.emailCobranca || '' };
    });
  }

  async pdf(u: UsuarioLogado, id: string) {
    const { os, empresa, pix, logo } = await this.dados(u, id);
    return { nome: nomePdfOs(os.numero), conteudo: await pdfDaOs(os, empresa, pix, logo) };
  }

  /** Rascunho para a tela: destinatário, assunto e mensagem sugeridos. */
  async rascunho(u: UsuarioLogado, id: string) {
    const { os, empresa, emailCliente } = await this.dados(u, id);
    return {
      para: emailCliente,
      assunto: `Ordem de serviço nº ${os.numero} - ${empresa.nomeFantasia || empresa.razaoSocial}`,
      mensagem: mensagemPadraoOs(os),
      anexo: nomePdfOs(os.numero),
    };
  }

  /** Envia pela caixa da empresa: mensagem do usuário + resumo da OS em HTML + PDF anexo. */
  async enviar(u: UsuarioLogado, id: string, d: { para: string; assunto: string; mensagem: string }) {
    const { os, empresa, pix, logo } = await this.dados(u, id);
    const para = listaDeEmails(d.para);
    if (!para.length) throw new BadRequestException('Informe o e-mail do cliente');
    const { texto, html } = emailDaOs(os, empresa, pix, d.mensagem, !!logo);
    const pdf = await pdfDaOs(os, empresa, pix, logo);
    return this.email.enviar(u, {
      pessoaId: os.cliente.id,
      osId: id,
      para,
      assunto: d.assunto,
      texto,
      html,
      manual: true,
      anexos: [
        { nome: nomePdfOs(os.numero), conteudo: pdf, tipo: 'application/pdf' },
        ...(logo ? [anexoLogo(logo)] : []),
      ],
    });
  }
}
