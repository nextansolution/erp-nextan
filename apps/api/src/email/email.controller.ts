import { BadRequestException, Body, Controller, Get, Header, HttpCode, Injectable, Logger, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { and, desc, eq, ilike, isNotNull, isNull, or, SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Publico, Usuario, UsuarioLogado } from '../common/auth';
import { cifrar, decifrar } from '../common/cripto';
import { ZodPipe } from '../common/zod.pipe';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { contasEmail, mensagens, pessoas, usuarios } from '../db/schema';
import { CobrancaService } from '../financeiro/cobranca.service';
import { EmailService, listaDeEmails } from './email.service';
import { TransporteEmail } from './transporte';

const host = z.string().trim().min(3).max(200).regex(/^[a-zA-Z0-9.-]+$/, 'Servidor inválido');
const contaSchema = z.object({
  nomeRemetente: z.string().trim().min(2).max(150),
  endereco: z.email('E-mail inválido').max(200),
  usuario: z.string().trim().min(2).max(200),
  /** Só entrada. Em branco ao alterar = mantém a atual. */
  senha: z.string().max(500).optional(),
  smtpHost: host,
  smtpPorta: z.coerce.number().int().min(1).max(65535).default(465),
  smtpSeguro: z.boolean().default(true),
  imapHost: host.nullable().optional().or(z.literal('').transform(() => null)),
  imapPorta: z.coerce.number().int().min(1).max(65535).default(993),
  imapSeguro: z.boolean().default(true),
  pastaEntrada: z.string().trim().min(1).max(100).default('INBOX'),
  pastaEnviados: z
    .string()
    .trim()
    .max(100)
    .nullable()
    .optional()
    .transform((v) => v || null),
  enviarBoletoAutomatico: z.boolean().default(true),
  ativo: z.boolean().default(true),
});

const filtroSchema = z.object({
  pessoaId: z.uuid().optional(),
  lancamentoId: z.uuid().optional(),
  limite: z.coerce.number().int().min(1).max(200).default(100),
});
const enviadasSchema = z.object({
  busca: z.string().trim().max(100).optional(),
  /** ENVIADA (ainda não aberto), ABERTA, ERRO (falhou ou devolvido), SEM_DESTINATARIO. */
  situacao: z.enum(['ENVIADA', 'ABERTA', 'ERRO', 'SEM_DESTINATARIO']).optional(),
  usuarioId: z.uuid().optional(),
  osId: z.uuid().optional(),
  pagina: z.coerce.number().int().min(1).default(1),
});
const POR_PAGINA = 30;
/** GIF transparente de 1x1. */
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

const responderSchema = z.object({ texto: z.string().trim().min(1, 'Escreva a resposta').max(20_000) });
const novoSchema = z.object({
  pessoaId: z.uuid(),
  assunto: z.string().trim().min(2).max(200),
  texto: z.string().trim().min(1).max(20_000),
  para: z.string().trim().max(600).optional(),
});

function publica(c: typeof contasEmail.$inferSelect | undefined) {
  if (!c) return null;
  const { senhaCifrada, imapUltimoUid, imapUidValidity, ...resto } = c;
  return { ...resto, senhaConfigurada: !!senhaCifrada };
}

/** Configuração da caixa de e-mail da empresa (SMTP/IMAP da hospedagem). */
@Controller('email')
export class EmailController {
  constructor(
    private readonly dbs: DbService,
    private readonly email: EmailService,
    private readonly transporte: TransporteEmail,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get('conta')
  conta(@Usuario() u: UsuarioLogado) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => publica((await tx.select().from(contasEmail))[0]));
  }

  @Put('conta')
  @Perfis('ADMIN')
  salvar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(contaSchema)) d: z.infer<typeof contaSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(contasEmail);
      const { senha, ...campos } = d;
      if (!antes && !senha) throw new BadRequestException('Informe a senha do e-mail');
      const senhaCifrada = senha ? cifrar({ senha }) : antes!.senhaCifrada;
      // Trocou de caixa: recomeça a leitura a partir de agora.
      const mudouCaixa = antes && (antes.imapHost !== campos.imapHost || antes.usuario !== campos.usuario || antes.pastaEntrada !== campos.pastaEntrada);
      const leitura = !antes || mudouCaixa ? { imapUltimoUid: null, imapUidValidity: null, criadoEm: new Date() } : {};
      const [depois] = antes
        ? await tx
            .update(contasEmail)
            .set({ ...campos, senhaCifrada, ...leitura, ultimoErro: null, atualizadoEm: new Date() })
            .where(eq(contasEmail.id, antes.id))
            .returning()
        : await tx
            .insert(contasEmail)
            .values({ ...campos, senhaCifrada, empresaId: u.empresaId })
            .returning();
      await this.auditoria.registrar(tx, u, antes ? 'ALTERAR' : 'CRIAR', 'conta_email', depois.id, publica(antes), {
        ...publica(depois),
        ...(senha ? { senhaAlterada: true } : {}),
      });
      return publica(depois);
    });
  }

  /** Testa o login no SMTP e no IMAP com a configuração salva. */
  @Post('conta/testar')
  @HttpCode(200)
  @Perfis('ADMIN')
  async testar(@Usuario() u: UsuarioLogado) {
    const c = await this.dbs.comEmpresa(u.empresaId, async (tx) => (await tx.select().from(contasEmail))[0]);
    if (!c) throw new BadRequestException('Salve a configuração de e-mail antes de testar');
    return this.transporte.testar(this.email.acesso(c));
  }

  /** Testa o login da caixa de e-mail própria do usuário (Usuários > E-mail de envio), no servidor da caixa geral. */
  @Post('usuarios/:id/testar')
  @HttpCode(200)
  @Perfis('ADMIN')
  async testarUsuario(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    const { c, dono } = await this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [c] = await tx.select().from(contasEmail);
      // usuarios não tem RLS: filtra pela empresa.
      const [dono] = await tx
        .select({ emailEnvio: usuarios.emailEnvio, senha: usuarios.emailEnvioSenhaCifrada })
        .from(usuarios)
        .where(and(eq(usuarios.id, id), eq(usuarios.empresaId, u.empresaId)));
      return { c, dono };
    });
    if (!c) throw new BadRequestException('Configure primeiro o e-mail da empresa: o usuário usa o mesmo servidor');
    if (!dono) throw new NotFoundException('Usuário não encontrado');
    if (!dono.emailEnvio || !dono.senha) throw new BadRequestException('Salve o e-mail de envio e a senha do usuário antes de testar');
    const geral = this.email.acesso(c);
    const r = await this.transporte.testar({ ...geral, endereco: dono.emailEnvio, usuario: dono.emailEnvio, senha: decifrar<{ senha: string }>(dono.senha).senha, imapHost: null });
    return { smtp: r.smtp };
  }

  /** Imagem invisível do e-mail: quando o programa do cliente a carrega, o e-mail conta como aberto. */
  @Get('aberto/:codigo')
  @Publico()
  @Header('Content-Type', 'image/gif')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  async aberto(@Param('codigo') codigo: string) {
    try {
      await this.email.registrarAbertura(String(codigo).replace(/\.gif$/, ''));
    } catch {
      /* nunca falha para quem abriu o e-mail */
    }
    return GIF;
  }

  /** Lê a caixa de entrada agora (o ERP também lê sozinho de tempos em tempos). */
  @Post('sincronizar')
  @HttpCode(200)
  sincronizar(@Usuario() u: UsuarioLogado) {
    return this.email.sincronizar(u.empresaId);
  }
}

/** Histórico de conversas com os clientes e avisos de respostas novas. */
@Controller('mensagens')
export class MensagensController {
  constructor(
    private readonly dbs: DbService,
    private readonly email: EmailService,
  ) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(filtroSchema)) f: z.infer<typeof filtroSchema>) {
    if (!f.pessoaId && !f.lancamentoId) throw new BadRequestException('Informe o cliente ou o lançamento');
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const conds: SQL[] = [];
      if (f.pessoaId) conds.push(eq(mensagens.pessoaId, f.pessoaId));
      if (f.lancamentoId) conds.push(eq(mensagens.lancamentoId, f.lancamentoId));
      // RLS não cobre usuarios: o nome do autor vem por subconsulta filtrada pela empresa.
      return tx
        .select({
          m: mensagens,
          autor: sql<string | null>`(select u.nome from usuarios u where u.id = ${mensagens.usuarioId} and u.empresa_id = ${u.empresaId})`,
        })
        .from(mensagens)
        .where(and(...conds))
        .orderBy(desc(mensagens.criadoEm))
        .limit(f.limite)
        .then((r) => r.map(({ m, autor }) => ({ ...m, autor })));
    });
  }

  /** Log dos e-mails que o ERP mandou: para quem, por quem, se saiu, se voltou e se o cliente abriu. */
  @Get('enviadas')
  enviadas(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(enviadasSchema)) f: z.infer<typeof enviadasSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const conds: SQL[] = [eq(mensagens.direcao, 'SAIDA'), eq(mensagens.canal, 'EMAIL')];
      if (f.busca) {
        const t = `%${f.busca}%`;
        conds.push(or(ilike(mensagens.para, t), ilike(mensagens.assunto, t), ilike(pessoas.nome, t), ilike(pessoas.nomeFantasia, t))!);
      }
      if (f.usuarioId) conds.push(eq(mensagens.usuarioId, f.usuarioId));
      if (f.osId) conds.push(eq(mensagens.osId, f.osId));
      if (f.situacao === 'ABERTA') conds.push(isNotNull(mensagens.abertaEm));
      if (f.situacao === 'ENVIADA') conds.push(eq(mensagens.status, 'ENVIADA'), isNull(mensagens.abertaEm));
      if (f.situacao === 'ERRO') conds.push(or(eq(mensagens.status, 'ERRO'), eq(mensagens.status, 'DEVOLVIDA'))!);
      if (f.situacao === 'SEM_DESTINATARIO') conds.push(eq(mensagens.status, 'SEM_DESTINATARIO'));
      const onde = and(...conds);
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(mensagens).innerJoin(pessoas, eq(pessoas.id, mensagens.pessoaId)).where(onde);
      const itens = await tx
        .select({
          id: mensagens.id,
          criadoEm: mensagens.criadoEm,
          de: mensagens.de,
          para: mensagens.para,
          assunto: mensagens.assunto,
          status: mensagens.status,
          erro: mensagens.erro,
          abertaEm: mensagens.abertaEm,
          aberturas: mensagens.aberturas,
          leituraConfirmadaEm: mensagens.leituraConfirmadaEm,
          devolvidaEm: mensagens.devolvidaEm,
          rastreado: sql<boolean>`${mensagens.rastreio} is not null`,
          lancamentoId: mensagens.lancamentoId,
          pessoa: { id: pessoas.id, nome: pessoas.nome, nomeFantasia: pessoas.nomeFantasia },
          // RLS não cobre usuarios: o nome vem por subconsulta filtrada pela empresa.
          autor: sql<string | null>`(select u.nome from usuarios u where u.id = ${mensagens.usuarioId} and u.empresa_id = ${u.empresaId})`,
          respostas: sql<number>`(select count(*)::int from mensagens r where r.resposta_de_id = ${mensagens.id} and r.direcao = 'ENTRADA')`,
        })
        .from(mensagens)
        .innerJoin(pessoas, eq(pessoas.id, mensagens.pessoaId))
        .where(onde)
        .orderBy(desc(mensagens.criadoEm))
        .limit(POR_PAGINA)
        .offset((f.pagina - 1) * POR_PAGINA);
      return { total, porPagina: POR_PAGINA, itens };
    });
  }

  /** Respostas de clientes ainda não abertas: alimenta o aviso (pop-up) das telas. */
  @Get('nao-lidas')
  naoLidas(@Usuario() u: UsuarioLogado) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const naoLida = and(eq(mensagens.direcao, 'ENTRADA'), isNull(mensagens.lidaEm));
      const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(mensagens).where(naoLida);
      const itens = await tx
        .select({
          id: mensagens.id,
          de: mensagens.de,
          assunto: mensagens.assunto,
          trecho: sql<string>`left(${mensagens.texto}, 200)`,
          criadoEm: mensagens.criadoEm,
          lancamentoId: mensagens.lancamentoId,
          pessoa: { id: pessoas.id, nome: pessoas.nome, nomeFantasia: pessoas.nomeFantasia },
        })
        .from(mensagens)
        .innerJoin(pessoas, eq(pessoas.id, mensagens.pessoaId))
        .where(naoLida)
        .orderBy(desc(mensagens.criadoEm))
        .limit(20);
      return { total, itens };
    });
  }

  @Post(':id/lida')
  @HttpCode(200)
  lida(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [m] = await tx
        .update(mensagens)
        .set({ lidaEm: new Date(), lidaPor: u.id })
        .where(and(eq(mensagens.id, id), isNull(mensagens.lidaEm)))
        .returning({ id: mensagens.id });
      return { ok: true, marcada: !!m };
    });
  }

  /** Responde ao cliente pelo ERP: sai pela caixa da empresa, na mesma conversa. */
  @Post(':id/responder')
  @Perfis('FINANCEIRO', 'OPERACIONAL')
  async responder(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(responderSchema)) d: z.infer<typeof responderSchema>) {
    const original = await this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [m] = await tx.select().from(mensagens).where(eq(mensagens.id, id));
      if (!m) throw new NotFoundException('Mensagem não encontrada');
      if (m.direcao !== 'ENTRADA') throw new BadRequestException('Só é possível responder mensagens recebidas');
      await tx.update(mensagens).set({ lidaEm: new Date(), lidaPor: u.id }).where(and(eq(mensagens.id, id), isNull(mensagens.lidaEm)));
      return m;
    });
    const para = listaDeEmails(original.de?.match(/<([^>]+)>/)?.[1] ?? original.de);
    if (!para.length) throw new BadRequestException('Não encontrei o e-mail de quem mandou a mensagem');
    const assunto = /^(re|res|resp)\s*:/i.test(original.assunto ?? '') ? original.assunto! : `Re: ${original.assunto ?? ''}`.trim();
    const quando = original.criadoEm.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
    const citado = (original.texto ?? '').split('\n').map((l) => `> ${l}`).join('\n');
    return this.email.enviar(u, {
      pessoaId: original.pessoaId,
      lancamentoId: original.lancamentoId,
      cobrancaId: original.cobrancaId,
      para,
      assunto: assunto.slice(0, 200),
      texto: `${d.texto}\n\nEm ${quando}, ${original.de} escreveu:\n${citado}`,
      respostaDe: original,
      manual: true,
    });
  }

  /** E-mail novo para um cliente, fora de um boleto. */
  @Post()
  @Perfis('FINANCEIRO', 'OPERACIONAL')
  async novo(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(novoSchema)) d: z.infer<typeof novoSchema>) {
    const p = await this.dbs.comEmpresa(u.empresaId, async (tx) => (await tx.select().from(pessoas).where(eq(pessoas.id, d.pessoaId)))[0]);
    if (!p) throw new NotFoundException('Cliente não encontrado');
    const para = listaDeEmails(d.para || p.email || p.emailCobranca);
    if (!para.length) throw new BadRequestException('Cliente sem e-mail cadastrado: informe o destinatário');
    return this.email.enviar(u, { pessoaId: p.id, para, assunto: d.assunto, texto: d.texto, manual: true });
  }
}

/** Lê as caixas de entrada de todas as empresas de tempos em tempos. */
@Injectable()
export class LeituraEmails {
  private readonly log = new Logger('LeituraEmails');
  private rodando = false;

  constructor(
    private readonly dbs: DbService,
    private readonly email: EmailService,
    private readonly cobranca: CobrancaService,
  ) {}

  @Interval(Math.max(30, config.emailLeituraSegundos) * 1000)
  async lerTodas() {
    if (process.env.ROTINAS_DESLIGADAS === 'true' || this.rodando) return;
    this.rodando = true;
    const cliente = await this.dbs.pool.connect();
    try {
      const { rows } = await cliente.query('select pg_try_advisory_lock(hashtext($1)) as ok', ['leitura_emails']);
      if (!rows[0].ok) return;
      try {
        for (const empresaId of await this.cobranca.empresasAtivas()) {
          try {
            const r = await this.email.sincronizar(empresaId);
            if (r.registradas) this.log.log(`Empresa ${empresaId}: ${r.registradas} resposta(s) nova(s)`);
          } catch (e: any) {
            this.log.error(`Empresa ${empresaId}: ${e.message}`);
          }
        }
      } finally {
        await cliente.query('select pg_advisory_unlock(hashtext($1))', ['leitura_emails']);
      }
    } finally {
      cliente.release();
      this.rodando = false;
    }
  }
}
