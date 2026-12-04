import { Injectable } from '@nestjs/common';
import { sql, SQL } from 'drizzle-orm';
import type { UsuarioLogado } from '../common/auth';
import { hoje, inicioDoMes, somarDias, somarMeses, ultimoDiaDoMes } from '../common/datas';
import { DbService, Tx } from '../db/db.service';
import { FiltroAgrupado, FiltroFluxo } from './relatorios.schemas';

const n = (v: unknown) => Number(v ?? 0).toFixed(2);
const fimDoMes = (d: string) => `${d.slice(0, 7)}-${String(ultimoDiaDoMes(Number(d.slice(0, 4)), Number(d.slice(5, 7)))).padStart(2, '0')}`;

async function linhas<T = any>(tx: Tx, q: SQL): Promise<T[]> {
  const r: any = await tx.execute(q);
  return (r.rows ?? r) as T[];
}

/**
 * Relatórios financeiros. Tudo roda dentro de comEmpresa, então o RLS limita à empresa.
 * "Vencido" = em aberto com vencimento antes de hoje. Recebido/pago conta pela data do pagamento.
 */
@Injectable()
export class RelatoriosService {
  constructor(private readonly dbs: DbService) {}

  /** Números do painel: a receber, a pagar, vencidos, realizado no mês e inadimplentes. */
  resumo(u: UsuarioLogado, mes?: string) {
    const h = hoje();
    const ini = mes ? `${mes}-01` : inicioDoMes(h);
    const fim = fimDoMes(ini);
    const em7 = somarDias(h, 7);
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const r = await linhas(
        tx,
        sql`select
          l.tipo,
          coalesce(sum(l.valor) filter (where l.status = 'ABERTO'), 0) as aberto,
          coalesce(sum(l.valor) filter (where l.status = 'ABERTO' and l.vencimento < ${h}), 0) as vencido,
          count(*) filter (where l.status = 'ABERTO' and l.vencimento < ${h})::int as qtde_vencidos,
          coalesce(sum(l.valor) filter (where l.status = 'ABERTO' and l.vencimento between ${h} and ${em7}), 0) as proximos7,
          coalesce(sum(l.valor) filter (where l.status <> 'CANCELADO' and l.vencimento between ${ini} and ${fim}), 0) as previsto_mes,
          coalesce(sum(coalesce(l.valor_pago, l.valor)) filter (where l.status = 'PAGO' and l.pago_em between ${ini} and ${fim}), 0) as realizado_mes
        from lancamentos l
        group by l.tipo
        order by l.tipo`,
      );
      const por = (t: string) => {
        const x = r.find((y: any) => y.tipo === t) ?? {};
        return {
          aberto: n(x.aberto),
          vencido: n(x.vencido),
          qtdeVencidos: Number(x.qtde_vencidos ?? 0),
          proximos7: n(x.proximos7),
          previstoMes: n(x.previsto_mes),
          realizadoMes: n(x.realizado_mes),
        };
      };
      const [{ inadimplentes }] = await linhas(
        tx,
        sql`select count(distinct pessoa_id)::int as inadimplentes from lancamentos where tipo = 'RECEBER' and status = 'ABERTO' and vencimento < ${h}`,
      );
      const receber = por('RECEBER');
      const pagar = por('PAGAR');
      return {
        mes: ini.slice(0, 7),
        hoje: h,
        receber,
        pagar,
        inadimplentes,
        resultadoMes: (Number(receber.realizadoMes) - Number(pagar.realizadoMes)).toFixed(2),
      };
    });
  }

  /**
   * Fluxo de caixa por período: realizado (pela data do pagamento) e previsto
   * (em aberto, pela data de vencimento), com saldo acumulado.
   * Em aberto vencidos antes de hoje aparecem à parte, em "atrasados".
   */
  fluxo(u: UsuarioLogado, f: FiltroFluxo) {
    const h = hoje();
    const de = f.de ?? inicioDoMes(somarMeses(h, -2));
    const ate = f.ate ?? fimDoMes(somarMeses(h, 3));
    const unidade = { dia: 'day', semana: 'week', mes: 'month' }[f.agrupar];
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const rs = await linhas(
        tx,
        sql`with mov as (
            select date_trunc(${unidade}, pago_em)::date as periodo, tipo, coalesce(valor_pago, valor) as v, 'R' as k
              from lancamentos where status = 'PAGO' and pago_em between ${de} and ${ate}
            union all
            select date_trunc(${unidade}, vencimento)::date, tipo, valor, 'P'
              from lancamentos where status = 'ABERTO' and vencimento >= ${h} and vencimento between ${de} and ${ate}
          )
          select to_char(periodo, 'YYYY-MM-DD') as periodo,
            coalesce(sum(v) filter (where tipo = 'RECEBER' and k = 'R'), 0) as entradas_realizadas,
            coalesce(sum(v) filter (where tipo = 'PAGAR' and k = 'R'), 0) as saidas_realizadas,
            coalesce(sum(v) filter (where tipo = 'RECEBER' and k = 'P'), 0) as entradas_previstas,
            coalesce(sum(v) filter (where tipo = 'PAGAR' and k = 'P'), 0) as saidas_previstas
          from mov group by periodo order by periodo`,
      );
      let acumulado = 0;
      const periodos = rs.map((x: any) => {
        const entradas = Number(x.entradas_realizadas) + Number(x.entradas_previstas);
        const saidas = Number(x.saidas_realizadas) + Number(x.saidas_previstas);
        acumulado += entradas - saidas;
        return {
          periodo: x.periodo,
          entradasRealizadas: n(x.entradas_realizadas),
          saidasRealizadas: n(x.saidas_realizadas),
          entradasPrevistas: n(x.entradas_previstas),
          saidasPrevistas: n(x.saidas_previstas),
          saldo: (entradas - saidas).toFixed(2),
          saldoAcumulado: acumulado.toFixed(2),
        };
      });
      const [at] = await linhas(
        tx,
        sql`select coalesce(sum(valor) filter (where tipo = 'RECEBER'), 0) as receber, coalesce(sum(valor) filter (where tipo = 'PAGAR'), 0) as pagar
            from lancamentos where status = 'ABERTO' and vencimento < ${h}`,
      );
      return { de, ate, agrupar: f.agrupar, hoje: h, periodos, atrasados: { receber: n(at.receber), pagar: n(at.pagar) } };
    });
  }

  /** Clientes com contas a receber vencidas, do maior valor para o menor, e o total por faixa de atraso. */
  inadimplencia(u: UsuarioLogado) {
    const h = hoje();
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const clientes = await linhas(
        tx,
        sql`select p.id, p.nome, p.nome_fantasia as "nomeFantasia", p.telefone, p.email,
              count(*)::int as qtde,
              sum(l.valor)::numeric(14,2)::text as total,
              min(l.vencimento)::text as "maisAntigo",
              (${h}::date - min(l.vencimento))::int as "diasAtraso"
            from lancamentos l join pessoas p on p.id = l.pessoa_id
            where l.tipo = 'RECEBER' and l.status = 'ABERTO' and l.vencimento < ${h}
            group by p.id order by sum(l.valor) desc`,
      );
      const [fx] = await linhas(
        tx,
        sql`select
              coalesce(sum(valor) filter (where ${h}::date - vencimento between 1 and 30), 0) as f30,
              coalesce(sum(valor) filter (where ${h}::date - vencimento between 31 and 60), 0) as f60,
              coalesce(sum(valor) filter (where ${h}::date - vencimento between 61 and 90), 0) as f90,
              coalesce(sum(valor) filter (where ${h}::date - vencimento > 90), 0) as f90mais,
              coalesce(sum(valor), 0) as total
            from lancamentos where tipo = 'RECEBER' and status = 'ABERTO' and vencimento < ${h}`,
      );
      const [{ carteira }] = await linhas(
        tx,
        sql`select coalesce(sum(valor), 0) as carteira from lancamentos where tipo = 'RECEBER' and status = 'ABERTO'`,
      );
      return {
        hoje: h,
        total: n(fx.total),
        /** Quanto do total em aberto já está vencido, em %. */
        percentualDaCarteira: Number(carteira) > 0 ? ((Number(fx.total) / Number(carteira)) * 100).toFixed(1) : '0.0',
        faixas: [
          { faixa: '1 a 30 dias', valor: n(fx.f30) },
          { faixa: '31 a 60 dias', valor: n(fx.f60) },
          { faixa: '61 a 90 dias', valor: n(fx.f90) },
          { faixa: 'Mais de 90 dias', valor: n(fx.f90mais) },
        ],
        clientes,
      };
    });
  }

  /**
   * Contas a receber ou a pagar somadas por categoria, por cliente/fornecedor ou por mês.
   * Pagos contam pela data do pagamento; os demais, pelo vencimento.
   */
  agrupado(u: UsuarioLogado, f: FiltroAgrupado) {
    const h = hoje();
    const de = f.de ?? inicioDoMes(h);
    const ate = f.ate ?? fimDoMes(h);
    const data = f.situacao === 'PAGO' ? sql`l.pago_em` : sql`l.vencimento`;
    const conds: SQL[] = [sql`l.tipo = ${f.tipo}`, sql`${data} between ${de} and ${ate}`];
    if (f.situacao === 'TODOS') conds.push(sql`l.status <> 'CANCELADO'`);
    else if (f.situacao === 'VENCIDO') conds.push(sql`l.status = 'ABERTO' and l.vencimento < ${h}`);
    else conds.push(sql`l.status = ${f.situacao}`);
    const chave =
      f.por === 'categoria'
        ? sql`coalesce(nullif(l.categoria, ''), 'Sem categoria')`
        : f.por === 'pessoa'
          ? sql`coalesce(nullif(p.nome_fantasia, ''), p.nome)`
          : sql`to_char(${data}, 'YYYY-MM')`;
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const grupos = await linhas(
        tx,
        sql`select ${chave} as grupo, count(*)::int as qtde,
              sum(l.valor)::numeric(14,2)::text as total,
              coalesce(sum(coalesce(l.valor_pago, l.valor)) filter (where l.status = 'PAGO'), 0)::numeric(14,2)::text as pago,
              coalesce(sum(l.valor) filter (where l.status = 'ABERTO'), 0)::numeric(14,2)::text as aberto
            from lancamentos l join pessoas p on p.id = l.pessoa_id
            where ${sql.join(conds, sql` and `)}
            group by 1 order by ${f.por === 'mes' ? sql`1` : sql`sum(l.valor) desc`}`,
      );
      const total = grupos.reduce((s: number, g: any) => s + Number(g.total), 0);
      return {
        tipo: f.tipo,
        por: f.por,
        situacao: f.situacao,
        de,
        ate,
        total: total.toFixed(2),
        grupos: grupos.map((g: any) => ({ ...g, percentual: total > 0 ? ((Number(g.total) / total) * 100).toFixed(1) : '0.0' })),
      };
    });
  }
}
