import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { and, asc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { cifrar, decifrar } from '../common/cripto';
import { parcial, ZodPipe } from '../common/zod.pipe';
import { DbService, Tx } from '../db/db.service';
import { contasBancarias } from '../db/schema';
import { chavePixSchema } from '../pagamento/pix';
import { bancoDoCatalogo, CATALOGO } from './catalogo';
import { PedirToken, pedirTokenHttps, testarConexao } from './conexao';

const percentual = z.union([z.number(), z.string()]).transform(String).refine((v) => Number(v) >= 0 && Number(v) <= 100, 'Percentual inválido');
const base = z.object({
  nome: z.string().trim().min(2).max(100),
  provedor: z.enum(['CORA', 'C6', 'SIMULADO', 'MANUAL']),
  agencia: z.string().max(10).nullable().optional(),
  conta: z.string().max(20).nullable().optional(),
  ambiente: z.enum(['homologacao', 'producao']).default('homologacao'),
  /** Só entrada: nunca é devolvido pela API. */
  credenciais: z.record(z.string(), z.string()).optional(),
  padrao: z.boolean().default(false),
  ativo: z.boolean().optional(),
  multaPercentual: percentual.optional(),
  jurosMesPercentual: percentual.optional(),
  /** Chave Pix da conta (QR code de Pix na OS/pedido). Vazio tira a chave. */
  chavePix: z.union([chavePixSchema, z.literal('').transform(() => null), z.null()]).optional(),
  pixNome: z.string().trim().max(25, 'Até 25 letras').nullable().optional(),
  pixCidade: z.string().trim().max(15, 'Até 15 letras').nullable().optional(),
});
const criarSchema = base;
const alterarSchema = parcial(base);

function lerCredenciais(cifradas: string | null): Record<string, string> {
  if (!cifradas) return {};
  try {
    return decifrar(cifradas);
  } catch {
    return {};
  }
}

/**
 * Junta as credenciais novas com as que já estavam guardadas: campo em branco
 * mantém o valor antigo (a tela nunca recebe os valores de volta para reenviar).
 * Só entram os campos que o banco usa.
 */
function juntarCredenciais(provedor: string, antigas: Record<string, string>, novas: Record<string, string>) {
  const campos = bancoDoCatalogo(provedor)?.campos.map((c) => c.chave) ?? [];
  const r: Record<string, string> = {};
  for (const k of campos) {
    const v = novas[k]?.trim();
    if (v) r[k] = v;
    else if (antigas[k]) r[k] = antigas[k];
  }
  return r;
}

/** Credenciais completas = todos os campos obrigatórios do banco preenchidos. */
function situacaoCredenciais(provedor: string, cred: Record<string, string>) {
  const campos = bancoDoCatalogo(provedor)?.campos ?? [];
  const preenchidas = campos.filter((c) => cred[c.chave]).map((c) => c.chave);
  return { credenciaisPreenchidas: preenchidas, credenciaisConfiguradas: campos.length > 0 && campos.every((c) => !c.obrigatorio || cred[c.chave]) };
}

/** O que sai da API: sem credenciais (só quais campos estão preenchidos), com a URL do webhook pronta para colar no banco. */
function publica(c: typeof contasBancarias.$inferSelect) {
  const { credenciaisCifradas, webhookToken, ...resto } = c;
  return {
    ...resto,
    ...situacaoCredenciais(c.provedor, lerCredenciais(credenciaisCifradas)),
    webhookCaminho: `/api/webhooks/bancos/${c.empresaId}/${c.id}/${webhookToken}`,
  };
}

/** Contas bancárias de cobrança (Cora, C6...). Só administradores mexem. */
@Controller('contas-bancarias')
export class ContasBancariasController {
  /** Como o teste pede o token ao banco (trocado nos testes automáticos). */
  pedirToken: PedirToken = pedirTokenHttps;

  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Bancos disponíveis e o que cada um pede para a integração. */
  @Get('bancos')
  bancos() {
    return CATALOGO.map(({ token, ...b }) => b);
  }

  /** Testa a conexão com o banco usando as credenciais guardadas. Não altera nada. */
  @Post(':id/testar')
  @Perfis('ADMIN')
  async testar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [c] = await tx.select().from(contasBancarias).where(eq(contasBancarias.id, id));
      if (!c) throw new NotFoundException('Conta não encontrada');
      return c;
    });
    return testarConexao(c.provedor, c.ambiente as 'homologacao' | 'producao', lerCredenciais(c.credenciaisCifradas), this.pedirToken);
  }

  @Get()
  listar(@Usuario() u: UsuarioLogado) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) =>
      (await tx.select().from(contasBancarias).orderBy(asc(contasBancarias.nome))).map(publica),
    );
  }

  @Post()
  @Perfis('ADMIN')
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(criarSchema)) d: z.infer<typeof criarSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const { credenciais, ...campos } = d;
      const jaTemPadrao = (await tx.select({ id: contasBancarias.id }).from(contasBancarias).where(eq(contasBancarias.padrao, true))).length > 0;
      const padrao = d.padrao || !jaTemPadrao; // a primeira conta vira a padrão
      if (padrao) await this.tirarPadrao(tx);
      const [c] = await tx
        .insert(contasBancarias)
        .values({
          ...campos,
          padrao,
          empresaId: u.empresaId,
          webhookToken: randomBytes(24).toString('hex'),
          credenciaisCifradas: credenciais ? cifrar(juntarCredenciais(d.provedor, {}, credenciais)) : null,
        })
        .returning();
      await this.auditoria.registrar(tx, u, 'CRIAR', 'conta_bancaria', c.id, null, publica(c));
      return publica(c);
    });
  }

  @Patch(':id')
  @Perfis('ADMIN')
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarSchema)) d: z.infer<typeof alterarSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(contasBancarias).where(eq(contasBancarias.id, id));
      if (!antes) throw new NotFoundException('Conta não encontrada');
      const { credenciais, ...campos } = d;
      if (d.padrao) await this.tirarPadrao(tx, id);
      const provedor = d.provedor ?? antes.provedor;
      // Trocou de banco: as credenciais do banco antigo não servem mais.
      const antigas = provedor === antes.provedor ? lerCredenciais(antes.credenciaisCifradas) : {};
      const novasCred = credenciais || provedor !== antes.provedor ? juntarCredenciais(provedor, antigas, credenciais ?? {}) : null;
      const [depois] = await tx
        .update(contasBancarias)
        .set({
          ...campos,
          ...(novasCred ? { credenciaisCifradas: Object.keys(novasCred).length ? cifrar(novasCred) : null } : {}),
          atualizadoEm: new Date(),
        })
        .where(eq(contasBancarias.id, id))
        .returning();
      await this.auditoria.registrar(tx, u, 'ALTERAR', 'conta_bancaria', id, publica(antes), {
        ...publica(depois),
        ...(credenciais ? { credenciaisAlteradas: true } : {}),
      });
      return publica(depois);
    });
  }

  private tirarPadrao(tx: Tx, excetoId?: string) {
    return tx
      .update(contasBancarias)
      .set({ padrao: false })
      .where(excetoId ? and(eq(contasBancarias.padrao, true), ne(contasBancarias.id, excetoId)) : eq(contasBancarias.padrao, true));
  }
}
