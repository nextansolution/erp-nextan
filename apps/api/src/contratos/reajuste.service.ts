import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gte, inArray, lte, ne, notExists, sql } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Data, hoje as hojeBr, inicioDoMes, somarMeses } from '../common/datas';
import { DbService, Tx } from '../db/db.service';
import { cobrancas, contratoItens, contratos, lancamentos, reajustes } from '../db/schema';
import { calcularParcela } from '../financeiro/faturamento';
import { Indice, IndicesService } from '../indices/indices.service';
import { acumular, escolherPeriodo, percentualAplicavel, reajustar } from '../indices/reajuste';
import { valorDoContrato } from './contratos.service';

type Autor = { id: string | null; empresaId: string };
type Contrato = typeof contratos.$inferSelect;

export type Calculo =
  | { pronto: true; origem: string; percentual: string; percentualIndice?: string; periodoInicio?: Data; periodoFim?: Data }
  | { pronto: false; motivo: string };

@Injectable()
export class ReajusteService {
  constructor(
    private readonly dbs: DbService,
    private readonly indices: IndicesService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Calcula o percentual do próximo reajuste (busca o índice se preciso). Fora de transação. */
  async calcular(c: Pick<Contrato, 'indiceReajuste' | 'percentualFixo' | 'proximoReajuste'>): Promise<Calculo> {
    if (!c.proximoReajuste || c.indiceReajuste === 'NENHUM') return { pronto: false, motivo: 'Contrato sem reajuste configurado' };
    if (c.indiceReajuste === 'FIXO') {
      if (!c.percentualFixo) return { pronto: false, motivo: 'Percentual fixo não informado' };
      return { pronto: true, origem: 'FIXO', percentual: Number(c.percentualFixo).toFixed(4) };
    }
    const mesBase = inicioDoMes(c.proximoReajuste);
    const meses = await this.indices.meses(c.indiceReajuste as Indice, somarMeses(mesBase, -14), somarMeses(mesBase, -1));
    const periodo = escolherPeriodo(c.proximoReajuste, new Set(meses.keys()));
    if (!periodo) return { pronto: false, motivo: `${c.indiceReajuste === 'IGPM' ? 'IGP-M' : 'IPCA'} dos últimos 12 meses ainda não disponível` };
    const valores = Array.from({ length: 12 }, (_, i) => meses.get(somarMeses(periodo.inicio, i))!);
    const acumulado = acumular(valores);
    return {
      pronto: true,
      origem: c.indiceReajuste,
      percentualIndice: acumulado,
      percentual: percentualAplicavel(acumulado),
      periodoInicio: periodo.inicio,
      periodoFim: periodo.fim,
    };
  }

  /** Prévia e histórico para a tela do contrato. */
  async consultar(empresaId: string, contratoId: string) {
    const c = await this.dbs.comEmpresa(empresaId, async (tx) => {
      const [x] = await tx.select({ contrato: contratos, valor: valorDoContrato }).from(contratos).where(eq(contratos.id, contratoId));
      return x;
    });
    if (!c) throw new NotFoundException('Contrato não encontrado');
    const calculo = await this.calcular(c.contrato);
    const historico = await this.dbs.comEmpresa(empresaId, (tx) =>
      tx.select().from(reajustes).where(eq(reajustes.contratoId, contratoId)).orderBy(desc(reajustes.dataBase)),
    );
    return {
      proximoReajuste: c.contrato.proximoReajuste,
      indice: c.contrato.indiceReajuste,
      valorAtual: c.valor,
      previa: calculo.pronto ? { ...calculo, valorNovo: this.valorNovoPrevisto(c.valor, calculo.percentual) } : calculo,
      historico,
    };
  }

  private valorNovoPrevisto(valor: string, percentual: string) {
    return reajustar(valor, percentual);
  }

  /**
   * Aplica o reajuste: corrige o preço dos itens, grava o histórico, empurra o próximo
   * aniversário 12 meses e corrige as parcelas futuras ainda sem boleto.
   */
  async aplicar(autor: Autor, contratoId: string, opcoes: { percentual?: string } = {}) {
    const [c] = await this.dbs.comEmpresa(autor.empresaId, (tx) => tx.select().from(contratos).where(eq(contratos.id, contratoId)));
    if (!c) throw new NotFoundException('Contrato não encontrado');
    if (!c.proximoReajuste) throw new BadRequestException('Contrato sem data de reajuste');
    const calculo: Calculo =
      opcoes.percentual !== undefined ? { pronto: true, origem: 'MANUAL', percentual: Number(opcoes.percentual).toFixed(4) } : await this.calcular(c);
    if (!calculo.pronto) throw new BadRequestException(calculo.motivo);

    return this.dbs.comEmpresa(autor.empresaId, async (tx) => {
      // Trava o contrato e confere que ninguém reajustou no meio do caminho.
      const [atual] = await tx.select().from(contratos).where(eq(contratos.id, contratoId)).for('update');
      if (atual.proximoReajuste !== c.proximoReajuste) throw new BadRequestException('Este reajuste já foi aplicado');
      const [{ valor: valorAnterior }] = await tx.select({ valor: valorDoContrato }).from(contratos).where(eq(contratos.id, contratoId));

      const itensC = await tx.select().from(contratoItens).where(eq(contratoItens.contratoId, contratoId));
      for (const it of itensC) {
        await tx
          .update(contratoItens)
          .set({ valorUnitario: reajustar(it.valorUnitario, calculo.percentual) })
          .where(eq(contratoItens.id, it.id));
      }
      const [{ valor: valorNovo }] = await tx.select({ valor: valorDoContrato }).from(contratos).where(eq(contratos.id, contratoId));
      const proximo = somarMeses(c.proximoReajuste!, 12);
      await tx.update(contratos).set({ proximoReajuste: proximo, atualizadoEm: new Date() }).where(eq(contratos.id, contratoId));

      const [r] = await tx
        .insert(reajustes)
        .values({
          empresaId: autor.empresaId,
          contratoId,
          dataBase: c.proximoReajuste!,
          origem: calculo.origem,
          periodoInicio: calculo.periodoInicio,
          periodoFim: calculo.periodoFim,
          percentual: calculo.percentual,
          valorAnterior,
          valorNovo,
          usuarioId: autor.id,
        })
        .returning();

      const corrigidas = await this.corrigirParcelasFuturas(tx, { ...atual, proximoReajuste: proximo }, c.proximoReajuste!, valorNovo);
      await this.auditoria.registrar(
        tx,
        autor,
        'REAJUSTAR',
        'contrato',
        contratoId,
        { valor: valorAnterior, proximoReajuste: c.proximoReajuste },
        { valor: valorNovo, proximoReajuste: proximo, percentual: calculo.percentual, origem: calculo.origem, parcelasCorrigidas: corrigidas },
      );
      return { ...r, parcelasCorrigidas: corrigidas };
    });
  }

  /** Parcelas a partir do aniversário, ainda abertas e sem boleto, passam a ter o valor novo. */
  private async corrigirParcelasFuturas(tx: Tx, c: Contrato, dataBase: Data, valorNovo: string) {
    const abertas = await tx
      .select()
      .from(lancamentos)
      .where(
        and(
          eq(lancamentos.contratoId, c.id),
          eq(lancamentos.status, 'ABERTO'),
          gte(lancamentos.competencia, inicioDoMes(dataBase)),
          notExists(
            tx
              .select({ x: sql`1` })
              .from(cobrancas)
              .where(and(eq(cobrancas.lancamentoId, lancamentos.id), inArray(cobrancas.status, ['PENDENTE', 'EMITIDA', 'PAGA']))),
          ),
        ),
      );
    let n = 0;
    for (const l of abertas) {
      const p = calcularParcela(c, valorNovo, l.competencia!);
      if (!p || p.valor === l.valor) continue;
      await tx.update(lancamentos).set({ valor: p.valor, atualizadoEm: new Date() }).where(eq(lancamentos.id, l.id));
      n++;
    }
    return n;
  }

  /** Contratos com aniversário vencido. Usado pela rotina diária. */
  async pendentes(empresaId: string, hoje: Data = hojeBr()) {
    return this.dbs.comEmpresa(empresaId, (tx) =>
      tx
        .select({ id: contratos.id })
        .from(contratos)
        .where(and(inArray(contratos.status, ['ATIVO', 'SUSPENSO']), ne(contratos.indiceReajuste, 'NENHUM'), lte(contratos.proximoReajuste, hoje))),
    );
  }
}
