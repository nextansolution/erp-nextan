import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq, inArray, or } from 'drizzle-orm';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { hoje } from '../common/datas';
import { DbService, Tx } from '../db/db.service';
import { cobrancas, lancamentos, notasServico, ordensServico, pedidos } from '../db/schema';
import { CobrancaService } from './cobranca.service';

/** O que o estorno desfaz: a OS inteira, o pedido inteiro ou uma conta avulsa/de contrato. */
export type AlvoEstorno = { tipo: 'OS' | 'PEDIDO' | 'LANCAMENTO'; id: string };
export const estornoSchema = z.object({});
export type DadosEstorno = z.infer<typeof estornoSchema>;

type Lancamento = typeof lancamentos.$inferSelect;
type NotaViva = { id: string; numero: string | null; status: string };

/**
 * Estorno: desfaz tudo o que está ligado ao faturamento, de uma vez.
 * - contas a receber (em aberto ou já recebidas) ficam canceladas, com os boletos/Pix vivos cancelados no banco;
 * - a NFS-e NÃO é cancelada aqui (decisão do Cleverson, 11/12/2026): o prazo de cancelamento é do governo,
 *   então o usuário cancela em Fiscal › NFS-e. O estorno só avisa quais notas continuam autorizadas;
 * - a OS volta para concluída e o pedido para aprovado, prontos para corrigir e faturar de novo.
 * O dinheiro que o cliente já pagou não volta sozinho: a devolução, se houver, é feita no banco.
 */
@Injectable()
export class EstornoService {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
    private readonly cobranca: CobrancaService,
  ) {}

  /** Conta a receber: se veio de OS ou pedido, o estorno é do documento inteiro. */
  async alvoDoLancamento(u: UsuarioLogado, lancamentoId: string): Promise<AlvoEstorno> {
    const [l] = await this.dbs.comEmpresa(u.empresaId, (tx) => tx.select().from(lancamentos).where(eq(lancamentos.id, lancamentoId)));
    if (!l) throw new NotFoundException('Lançamento não encontrado');
    if (l.tipo !== 'RECEBER') throw new BadRequestException('O estorno é para contas a receber');
    if ((l.origem === 'OS' || l.origem === 'PEDIDO') && l.origemId) return { tipo: l.origem, id: l.origemId };
    return { tipo: 'LANCAMENTO', id: l.id };
  }

  /** O que o estorno vai desfazer, para a tela confirmar com o usuário antes. */
  previa(u: UsuarioLogado, alvo: AlvoEstorno) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const { documento, contas, notas } = await this.levantar(tx, alvo, false);
      const vivas = contas.filter((l) => l.status !== 'CANCELADO');
      const pagas = vivas.filter((l) => l.status === 'PAGO');
      return {
        tipo: alvo.tipo,
        id: alvo.id,
        documento,
        contas: vivas.length,
        pagas: pagas.length,
        valorPago: pagas.reduce((s, l) => s + Number(l.valorPago ?? l.valor), 0).toFixed(2),
        boletos: (await this.cobrancasVivas(tx, vivas)).length,
        notas,
      };
    });
  }

  async estornar(u: UsuarioLogado, alvo: AlvoEstorno, _d: DadosEstorno = {}) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const { documento, contas, pessoaId, notas } = await this.levantar(tx, alvo, true);
      const vivas = contas.filter((l) => l.status !== 'CANCELADO');
      for (const l of vivas) {
        const [depois] = await tx.update(lancamentos).set({ status: 'CANCELADO', atualizadoEm: new Date() }).where(eq(lancamentos.id, l.id)).returning();
        await this.auditoria.registrar(tx, u, 'ESTORNAR', 'lancamento', l.id, l, depois);
      }
      for (const c of await this.cobrancasVivas(tx, vivas)) await this.cobranca.cancelarCobranca(tx, u, c);
      await this.cobranca.atualizarSituacaoCliente(tx, u, pessoaId, hoje());
      for (const contratoId of new Set(vivas.map((l) => l.contratoId).filter((x): x is string => !!x))) await this.cobranca.reativarSeEmDia(tx, u, contratoId, hoje());

      const resumo = { contasCanceladas: vivas.length, recebidasEstornadas: vivas.filter((l) => l.status === 'PAGO').length, notasParaCancelar: notas };
      if (alvo.tipo === 'OS') {
        await tx.update(ordensServico).set({ status: 'CONCLUIDA', atualizadoEm: new Date() }).where(eq(ordensServico.id, alvo.id));
        await this.auditoria.registrar(tx, u, 'ESTORNAR', 'os', alvo.id, { status: 'FATURADA' }, { status: 'CONCLUIDA', ...resumo });
      } else if (alvo.tipo === 'PEDIDO') {
        await tx.update(pedidos).set({ status: 'APROVADO', atualizadoEm: new Date() }).where(eq(pedidos.id, alvo.id));
        await this.auditoria.registrar(tx, u, 'ESTORNAR', 'pedido', alvo.id, { status: 'FATURADO' }, { status: 'APROVADO', ...resumo });
      }
      return { documento, ...resumo };
    });
  }

  /** Junta o documento, as contas dele e as NFS-e autorizadas/pendentes ligadas a ele. */
  private async levantar(tx: Tx, alvo: AlvoEstorno, travar: boolean): Promise<{ documento: string; pessoaId: string; contas: Lancamento[]; notas: NotaViva[] }> {
    let documento: string;
    let pessoaId: string;
    let contas: Lancamento[];
    if (alvo.tipo === 'OS') {
      const q = tx.select().from(ordensServico).where(eq(ordensServico.id, alvo.id));
      const [o] = travar ? await q.for('update') : await q;
      if (!o || o.excluidaEm) throw new NotFoundException('Ordem de serviço não encontrada');
      if (o.status !== 'FATURADA') throw new BadRequestException('Só dá para estornar OS faturada');
      documento = `OS ${o.numero}`;
      pessoaId = o.clienteId;
      contas = await tx.select().from(lancamentos).where(and(eq(lancamentos.origem, 'OS'), eq(lancamentos.origemId, o.id)));
    } else if (alvo.tipo === 'PEDIDO') {
      const q = tx.select().from(pedidos).where(eq(pedidos.id, alvo.id));
      const [p] = travar ? await q.for('update') : await q;
      if (!p) throw new NotFoundException('Pedido não encontrado');
      if (p.status !== 'FATURADO') throw new BadRequestException('Só dá para estornar pedido faturado');
      documento = `Pedido ${p.numero}`;
      pessoaId = p.clienteId;
      contas = await tx.select().from(lancamentos).where(and(eq(lancamentos.origem, 'PEDIDO'), eq(lancamentos.origemId, p.id)));
    } else {
      const q = tx.select().from(lancamentos).where(eq(lancamentos.id, alvo.id));
      const [l] = travar ? await q.for('update') : await q;
      if (!l) throw new NotFoundException('Lançamento não encontrado');
      if (l.tipo !== 'RECEBER') throw new BadRequestException('O estorno é para contas a receber');
      if (l.status === 'CANCELADO') throw new BadRequestException('Esta conta já está cancelada');
      documento = l.descricao;
      pessoaId = l.pessoaId;
      contas = [l];
    }
    if (alvo.tipo !== 'OS' && !contas.some((l) => l.status !== 'CANCELADO')) throw new BadRequestException('Não há lançamentos para estornar');

    const ids = contas.map((l) => l.id);
    const ligacao = [ids.length ? inArray(notasServico.lancamentoId, ids) : undefined, alvo.tipo === 'OS' ? eq(notasServico.osId, alvo.id) : undefined].filter((x) => !!x);
    const notas = ligacao.length
      ? await tx
          .select({ id: notasServico.id, numero: notasServico.numero, status: notasServico.status })
          .from(notasServico)
          .where(and(or(...ligacao), inArray(notasServico.status, ['EMITIDA', 'PENDENTE'])))
      : [];
    return { documento, pessoaId, contas, notas };
  }

  private cobrancasVivas(tx: Tx, contas: Lancamento[]) {
    if (!contas.length) return Promise.resolve([]);
    return tx
      .select()
      .from(cobrancas)
      .where(
        and(
          inArray(
            cobrancas.lancamentoId,
            contas.map((l) => l.id),
          ),
          inArray(cobrancas.status, ['PENDENTE', 'EMITIDA']),
        ),
      );
  }
}
