import { ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { config } from '../config';
import { DbService, Tx } from '../db/db.service';
import { empresas, usoIa, usuarios } from '../db/schema';

export type RecursoIa = 'ASSISTENTE' | 'WHATSAPP' | 'SUGESTAO_FISCAL' | 'MIGRACAO';

/** Preço da Anthropic em US$ por milhão de tokens (entrada, saída, leitura de cache). Gravar no cache custa 1,25 x a entrada. */
const PRECOS: Record<string, { entrada: number; saida: number; cache: number }> = {
  'claude-opus-5-5': { entrada: 4, saida: 20, cache: 0.2 },
  'claude-opus-5': { entrada: 5, saida: 25, cache: 0.5 },
  'claude-sonnet-5-5': { entrada: 2, saida: 10, cache: 0.1 },
  'claude-sonnet-5': { entrada: 2, saida: 10, cache: 0.2 },
  'claude-haiku-5-5': { entrada: 0.1, saida: 0.5, cache: 0.01 },
  'claude-fable-5-2': { entrada: 8, saida: 40, cache: 0.2 },
};

/** Soma o consumo (usage) de todas as chamadas ao Claude que uma mensagem precisou. */
export class Medidor {
  chamadas = 0;
  entrada = 0;
  saida = 0;
  cacheLeitura = 0;
  cacheEscrita = 0;

  somar(usage: any) {
    this.chamadas++;
    this.entrada += Number(usage?.input_tokens ?? 0);
    this.saida += Number(usage?.output_tokens ?? 0);
    this.cacheLeitura += Number(usage?.cache_read_input_tokens ?? 0);
    this.cacheEscrita += Number(usage?.cache_creation_input_tokens ?? 0);
  }

  /** IA local (Ollama, modelo aberto no servidor) não tem custo por mensagem. Claude desconhecido: preço do Opus 5.5. */
  custoUsd(modelo: string) {
    if (!modelo.startsWith('claude')) return 0;
    const p = PRECOS[modelo] ?? PRECOS['claude-opus-5-5'];
    return (this.entrada * p.entrada + this.saida * p.saida + this.cacheLeitura * p.cache + this.cacheEscrita * p.entrada * 1.25) / 1_000_000;
  }
}

export interface SituacaoIa {
  /** Mensagens por mês do plano (null = sem limite). */
  franquia: number | null;
  usadasFranquia: number;
  saldoExtra: number;
  usadasExtra: number;
  usadasMes: number;
  bloqueado: boolean;
  /** Data (AAAA-MM-DD) em que a franquia renova. */
  renovaEm: string;
}

/** Início do mês corrente no horário de Brasília (a franquia vira à meia-noite do dia 1º). */
const INICIO_MES = sql`(date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo')`;
const dataBr = (d: string) => d.split('-').reverse().join('/');

function proximoMes(): string {
  const [a, m] = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }).split('-').map(Number);
  return m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, '0')}-01`;
}

/**
 * Contabilidade e franquia do uso de IA por empresa. Toda chamada à API da
 * Anthropic passa por `medir`: confere a franquia antes e grava o consumo depois.
 */
@Injectable()
export class UsoIaService {
  private readonly log = new Logger('UsoIa');

  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /**
   * Roda `fn` (que chama o Claude e passa cada resposta para `medidor.somar`) só se a
   * empresa ainda tem franquia; no fim grava uma linha em uso_ia, mesmo se der erro no meio.
   */
  async medir<T>(u: { id: string | null; empresaId: string }, recurso: RecursoIa, modelo: string, fn: (medidor: Medidor) => Promise<T>): Promise<T> {
    await this.verificar(u.empresaId);
    const medidor = new Medidor();
    let erro: string | null = null;
    try {
      return await fn(medidor);
    } catch (e) {
      erro = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      if (medidor.chamadas > 0) await this.registrar(u, recurso, modelo, medidor, erro).catch((e) => this.log.error(`Não gravou o uso de IA: ${e?.message ?? e}`));
    }
  }

  /** Barra a mensagem com um aviso claro quando a franquia do mês e os pacotes extras acabaram. */
  async verificar(empresaId: string) {
    const s = await this.dbs.comEmpresa(empresaId, (tx) => this.situacaoTx(tx, empresaId));
    if (s.bloqueado) {
      throw new HttpException(
        `A franquia de IA da empresa acabou neste mês (${s.usadasFranquia} de ${s.franquia} mensagens). Ela renova em ${dataBr(s.renovaEm)}. ` +
          'Para continuar antes disso, contrate um pacote extra de mensagens com a NEXTAN.',
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
  }

  situacao(empresaId: string) {
    return this.dbs.comEmpresa(empresaId, (tx) => this.situacaoTx(tx, empresaId));
  }

  private async situacaoTx(tx: Tx, empresaId: string): Promise<SituacaoIa> {
    const [e] = await tx.select({ franquia: empresas.iaFranquiaMensal, saldo: empresas.iaSaldoExtra }).from(empresas).where(eq(empresas.id, empresaId));
    if (!e) throw new NotFoundException('Empresa não encontrada');
    const [c] = await tx
      .select({
        franquia: sql<number>`count(*) filter (where ${usoIa.origem} = 'FRANQUIA')::int`,
        extra: sql<number>`count(*) filter (where ${usoIa.origem} = 'EXTRA')::int`,
        total: sql<number>`count(*)::int`,
      })
      .from(usoIa)
      .where(gte(usoIa.criadoEm, INICIO_MES));
    return {
      franquia: e.franquia,
      usadasFranquia: c.franquia,
      saldoExtra: e.saldo,
      usadasExtra: c.extra,
      usadasMes: c.total,
      bloqueado: e.franquia !== null && c.franquia >= e.franquia && e.saldo <= 0,
      renovaEm: proximoMes(),
    };
  }

  private registrar(u: { id: string | null; empresaId: string }, recurso: RecursoIa, modelo: string, m: Medidor, erro: string | null) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      // Trava a linha da empresa: duas mensagens ao mesmo tempo não gastam a mesma vaga.
      await tx.execute(sql`select id from empresas where id = ${u.empresaId} for update`);
      const s = await this.situacaoTx(tx, u.empresaId);
      let origem = 'LIVRE';
      if (s.franquia !== null) {
        if (s.usadasFranquia < s.franquia) origem = 'FRANQUIA';
        else if (s.saldoExtra > 0) {
          origem = 'EXTRA';
          await tx.update(empresas).set({ iaSaldoExtra: sql`${empresas.iaSaldoExtra} - 1` }).where(eq(empresas.id, u.empresaId));
        } else origem = 'EXCEDIDO'; // só acontece se duas mensagens passaram juntas pela última vaga
      }
      await tx.insert(usoIa).values({
        empresaId: u.empresaId,
        usuarioId: u.id,
        recurso,
        modelo,
        chamadas: m.chamadas,
        tokensEntrada: m.entrada,
        tokensSaida: m.saida,
        tokensCacheLeitura: m.cacheLeitura,
        tokensCacheEscrita: m.cacheEscrita,
        custoUsd: m.custoUsd(modelo).toFixed(6),
        origem,
        erro: erro?.slice(0, 300) ?? null,
      });
    });
  }

  /** É ADMIN da empresa dona do ERP (NEXTAN)? Só ela vende e ajusta o plano de IA e vê o custo em dólar. */
  async ehPlataforma(u: UsuarioLogado) {
    if (u.perfil !== 'ADMIN' || !config.plataformaCnpjs.length) return false;
    const [e] = await this.dbs.comEmpresa(u.empresaId, (tx) => tx.select({ cnpj: empresas.cnpj }).from(empresas).where(eq(empresas.id, u.empresaId)));
    return !!e && config.plataformaCnpjs.includes(e.cnpj);
  }

  private async exigirPlataforma(u: UsuarioLogado) {
    if (!(await this.ehPlataforma(u))) throw new ForbiddenException('Só a NEXTAN pode alterar o plano de IA das empresas');
  }

  /** Tela "Uso de IA": situação da franquia, consumo do mês por recurso e por pessoa, últimos meses e últimas mensagens. */
  async painel(u: UsuarioLogado, mes?: string) {
    const plataforma = await this.ehPlataforma(u);
    const base = mes ? new Date(`${mes}-01T00:00:00-03:00`) : null;
    const inicio = base ? sql`${base.toISOString()}::timestamptz` : INICIO_MES;
    const fim = sql`(${inicio} + interval '1 month')`;
    const cotacao = config.iaCotacaoDolar;

    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const situacao = await this.situacaoTx(tx, u.empresaId);
      const doMes = and(gte(usoIa.criadoEm, inicio), lt(usoIa.criadoEm, fim));
      const somas = {
        mensagens: sql<number>`count(*)::int`,
        tokens: sql<number>`coalesce(sum(${usoIa.tokensEntrada} + ${usoIa.tokensSaida} + ${usoIa.tokensCacheLeitura} + ${usoIa.tokensCacheEscrita}), 0)::bigint`,
        custoUsd: sql<string>`coalesce(sum(${usoIa.custoUsd}), 0)`,
      };
      const porRecurso = await tx.select({ recurso: usoIa.recurso, ...somas }).from(usoIa).where(doMes).groupBy(usoIa.recurso).orderBy(desc(sql`count(*)`));
      const porUsuario = await tx
        .select({ usuario: sql<string>`coalesce(${usuarios.nome}, 'Sistema')`, ...somas })
        .from(usoIa)
        .leftJoin(usuarios, eq(usuarios.id, usoIa.usuarioId))
        .where(doMes)
        .groupBy(usuarios.nome)
        .orderBy(desc(sql`count(*)`));
      const mesCol = sql<string>`to_char(${usoIa.criadoEm} at time zone 'America/Sao_Paulo', 'YYYY-MM')`;
      const meses = await tx
        .select({ mes: mesCol, ...somas })
        .from(usoIa)
        .where(gte(usoIa.criadoEm, sql`${INICIO_MES} - interval '5 months'`))
        .groupBy(mesCol)
        .orderBy(desc(mesCol));
      const ultimas = await tx
        .select({
          criadoEm: usoIa.criadoEm,
          recurso: usoIa.recurso,
          usuario: usuarios.nome,
          chamadas: usoIa.chamadas,
          tokens: sql<number>`(${usoIa.tokensEntrada} + ${usoIa.tokensSaida} + ${usoIa.tokensCacheLeitura} + ${usoIa.tokensCacheEscrita})::int`,
          custoUsd: usoIa.custoUsd,
          origem: usoIa.origem,
          erro: usoIa.erro,
        })
        .from(usoIa)
        .leftJoin(usuarios, eq(usuarios.id, usoIa.usuarioId))
        .where(doMes)
        .orderBy(desc(usoIa.criadoEm))
        .limit(30);

      // O custo em dólar é informação da NEXTAN (quanto ela paga à Anthropic), não do cliente.
      const tirarCusto = <T extends { custoUsd?: unknown }>(l: T[]) => (plataforma ? l : l.map(({ custoUsd: _, ...r }) => r));
      const total = porRecurso.reduce((a, r) => ({ mensagens: a.mensagens + r.mensagens, tokens: a.tokens + Number(r.tokens), custoUsd: a.custoUsd + Number(r.custoUsd) }), { mensagens: 0, tokens: 0, custoUsd: 0 });
      return {
        plataforma,
        situacao,
        mes: mes ?? null,
        total: plataforma ? { ...total, custoReais: total.custoUsd * cotacao, cotacao } : { mensagens: total.mensagens, tokens: total.tokens },
        porRecurso: tirarCusto(porRecurso),
        porUsuario: tirarCusto(porUsuario),
        meses: tirarCusto(meses),
        ultimas: tirarCusto(ultimas),
      };
    });
  }

  /** Todas as empresas do ERP com o plano de IA e o consumo do mês (só NEXTAN). */
  async empresasPlataforma(u: UsuarioLogado) {
    await this.exigirPlataforma(u);
    // usuarios não tem RLS: dá a lista de empresas; os dados de cada uma são lidos "presos" a ela.
    const ids = await this.dbs.db.selectDistinct({ empresaId: usuarios.empresaId }).from(usuarios);
    const lista = [];
    for (const { empresaId } of ids) {
      lista.push(
        await this.dbs.comEmpresa(empresaId, async (tx) => {
          const [e] = await tx.select({ id: empresas.id, razaoSocial: empresas.razaoSocial, nomeFantasia: empresas.nomeFantasia, cnpj: empresas.cnpj, ativo: empresas.ativo }).from(empresas);
          const s = await this.situacaoTx(tx, empresaId);
          const [c] = await tx.select({ custoUsd: sql<string>`coalesce(sum(${usoIa.custoUsd}), 0)` }).from(usoIa).where(gte(usoIa.criadoEm, INICIO_MES));
          return { ...e, ...s, custoUsdMes: Number(c.custoUsd), custoReaisMes: Number(c.custoUsd) * config.iaCotacaoDolar };
        }),
      );
    }
    return lista.sort((a, b) => a.razaoSocial.localeCompare(b.razaoSocial));
  }

  /** Muda a franquia mensal de uma empresa (null = sem limite). */
  async definirFranquia(u: UsuarioLogado, empresaId: string, franquia: number | null) {
    await this.exigirPlataforma(u);
    return this.dbs.comEmpresa(empresaId, async (tx) => {
      const [antes] = await tx.select({ iaFranquiaMensal: empresas.iaFranquiaMensal }).from(empresas).where(eq(empresas.id, empresaId));
      if (!antes) throw new NotFoundException('Empresa não encontrada');
      await tx.update(empresas).set({ iaFranquiaMensal: franquia, atualizadoEm: new Date() }).where(eq(empresas.id, empresaId));
      await this.auditoria.registrar(tx, { id: null, empresaId }, 'ALTERAR', 'plano_ia', empresaId, antes, { iaFranquiaMensal: franquia, alteradoPor: `NEXTAN: ${u.nome}` });
      return this.situacaoTx(tx, empresaId);
    });
  }

  /** Soma (ou corrige, com número negativo) mensagens de pacote extra. O saldo nunca fica negativo. */
  async lancarPacote(u: UsuarioLogado, empresaId: string, mensagens: number) {
    await this.exigirPlataforma(u);
    return this.dbs.comEmpresa(empresaId, async (tx) => {
      const [antes] = await tx.select({ iaSaldoExtra: empresas.iaSaldoExtra }).from(empresas).where(eq(empresas.id, empresaId)).for('update');
      if (!antes) throw new NotFoundException('Empresa não encontrada');
      const saldo = Math.max(0, antes.iaSaldoExtra + mensagens);
      await tx.update(empresas).set({ iaSaldoExtra: saldo, atualizadoEm: new Date() }).where(eq(empresas.id, empresaId));
      await this.auditoria.registrar(tx, { id: null, empresaId }, 'ALTERAR', 'plano_ia', empresaId, antes, { iaSaldoExtra: saldo, pacote: mensagens, alteradoPor: `NEXTAN: ${u.nome}` });
      return this.situacaoTx(tx, empresaId);
    });
  }
}
