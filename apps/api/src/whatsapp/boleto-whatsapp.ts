import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gte } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { numeroInternacional } from '../common/celular';
import { DbService } from '../db/db.service';
import { cobrancas, lancamentos, mensagens, pessoas } from '../db/schema';
import { Envio, TransporteWhatsapp } from './cloud-api';
import { acesso, contaAtiva } from './conta';

const reais = (v: string) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
const dataBr = (d: string) => d.split('-').reverse().join('/');
const JANELA_MS = 24 * 60 * 60 * 1000;

/**
 * Manda o boleto/Pix ao cliente pelo WhatsApp. Regras da Meta e da LGPD:
 * só para cliente com opt-in; dentro da janela de 24 h (o cliente escreveu por
 * último há menos de 24 h) vai como mensagem comum; fora dela, só com o modelo
 * de mensagem aprovado na Meta.
 */
@Injectable()
export class BoletoWhatsappService {
  constructor(
    private readonly dbs: DbService,
    private readonly transporte: TransporteWhatsapp,
    private readonly auditoria: AuditoriaService,
  ) {}

  async enviar(u: UsuarioLogado, lancamentoId: string) {
    const d = await this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const conta = await contaAtiva(tx);
      if (!conta) throw new BadRequestException('O WhatsApp da empresa ainda não foi configurado (Configurações > Integrações > WhatsApp)');
      const [l] = await tx.select().from(lancamentos).where(eq(lancamentos.id, lancamentoId));
      if (!l) throw new NotFoundException('Lançamento não encontrado');
      const [c] = await tx
        .select()
        .from(cobrancas)
        .where(and(eq(cobrancas.lancamentoId, lancamentoId), eq(cobrancas.status, 'EMITIDA')))
        .orderBy(desc(cobrancas.criadoEm))
        .limit(1);
      if (!c) throw new BadRequestException('Este lançamento não tem boleto emitido em aberto: emita a cobrança antes');
      const [p] = await tx.select().from(pessoas).where(eq(pessoas.id, l.pessoaId));
      const para = numeroInternacional(p.whatsapp);
      if (!para) throw new BadRequestException(`${p.nome} não tem WhatsApp no cadastro`);
      if (!p.whatsappOptinEm) throw new BadRequestException(`${p.nome} não autorizou receber mensagens no WhatsApp (opt-in): marque a autorização no cadastro do cliente`);
      const [ultima] = await tx
        .select({ em: mensagens.criadoEm })
        .from(mensagens)
        .where(and(eq(mensagens.pessoaId, p.id), eq(mensagens.canal, 'WHATSAPP'), eq(mensagens.direcao, 'ENTRADA'), gte(mensagens.criadoEm, new Date(Date.now() - JANELA_MS))))
        .orderBy(desc(mensagens.criadoEm))
        .limit(1);
      return { conta, l, c, p, para, naJanela: !!ultima };
    });

    const { conta, l, c, p, para, naJanela } = d;
    const nomeArquivo = `boleto-${c.vencimento}.pdf`;
    const linhas = [
      `Olá, ${p.nomeFantasia || p.nome}! Segue o boleto de ${reais(c.valor)}, com vencimento em ${dataBr(c.vencimento)}.`,
      l.descricao,
      ...(c.linhaDigitavel ? [`Linha digitável: ${c.linhaDigitavel}`] : []),
      ...(c.pixCopiaCola ? ['Pix copia e cola:', c.pixCopiaCola] : []),
    ];
    const envios: Envio[] = [];
    if (naJanela) {
      if (c.urlPdf) envios.push({ tipo: 'documento', link: c.urlPdf, nomeArquivo, legenda: `Boleto ${reais(c.valor)} - vence ${dataBr(c.vencimento)}` });
      envios.push({ tipo: 'texto', texto: linhas.join('\n') });
    } else if (conta.modeloBoleto) {
      envios.push({
        tipo: 'modelo',
        nome: conta.modeloBoleto,
        idioma: conta.modeloIdioma,
        // Ordem combinada com o modelo cadastrado na Meta: {{1}} nome, {{2}} valor, {{3}} vencimento, {{4}} linha digitável ou Pix.
        parametros: [p.nomeFantasia || p.nome, reais(c.valor), dataBr(c.vencimento), c.linhaDigitavel || c.pixCopiaCola || '-'],
        ...(c.urlPdf ? { documento: { link: c.urlPdf, nomeArquivo } } : {}),
      });
    } else {
      throw new BadRequestException(
        'O cliente não escreveu para a empresa nas últimas 24 horas, e a Meta só deixa iniciar a conversa com um modelo de mensagem aprovado. Cadastre o modelo do boleto em Integrações > WhatsApp, ou envie por e-mail.',
      );
    }

    let idExterno: string | null = null;
    let erro: string | null = null;
    try {
      for (const e of envios) idExterno = (await this.transporte.enviar(acesso(conta), para, e)).id || idExterno;
    } catch (e: any) {
      erro = e?.message ?? 'Falha ao enviar';
    }

    const registro = await this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [m] = await tx
        .insert(mensagens)
        .values({
          empresaId: u.empresaId,
          pessoaId: p.id,
          lancamentoId: l.id,
          cobrancaId: c.id,
          canal: 'WHATSAPP',
          direcao: 'SAIDA',
          status: erro ? 'ERRO' : 'ENVIADA',
          de: conta.numeroExibicao ?? conta.phoneNumberId,
          para,
          assunto: `Boleto ${reais(c.valor)} - vence ${dataBr(c.vencimento)}`,
          texto: linhas.join('\n'),
          idMensagem: idExterno,
          erro,
          usuarioId: u.id,
        })
        .returning();
      await this.auditoria.registrar(tx, u, 'ENVIAR', 'mensagem', m.id, null, { canal: 'WHATSAPP', para, cobrancaId: c.id, status: m.status });
      return m;
    });
    // O erro fica registrado no histórico do cliente antes de voltar para quem pediu.
    if (erro) throw new BadRequestException(`O boleto não foi enviado: ${erro}`);
    return registro;
  }
}
