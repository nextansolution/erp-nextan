import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { desc, eq, ne } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { DbService, Tx } from '../db/db.service';
import { importacoes } from '../db/schema';
import { CAMPOS, TIPOS_MIGRACAO, TipoMigracao } from './campos';
import { lerArquivo, Tabela } from './leitura';
import { MapeadorIa } from './mapeador-ia';
import { abasConferencia, desfazer, executar, OpcoesImportacao, planejar, previa, resumir } from './motor';
import { escreverXlsx } from './xlsx';
import { camposFaltando, converterPlanilha, limparMapeamento, mapearPorTitulos } from './planilha';
import type { Pacote } from './registros';
import { converterVhsys, ehBackupVhsys } from './vhsys';

type Importacao = typeof importacoes.$inferSelect;

/** Descobre pelo mapeamento automático o que a planilha mais parece ser. */
function adivinharTipo(cab: string[]): TipoMigracao {
  let melhor: TipoMigracao = 'PESSOAS';
  let nota = -1;
  for (const tp of TIPOS_MIGRACAO) {
    const mapa = mapearPorTitulos(tp, cab);
    const n = mapa.filter(Boolean).length - camposFaltando(tp, mapa).length * 3;
    if (n > nota) {
      nota = n;
      melhor = tp;
    }
  }
  return melhor;
}

@Injectable()
export class MigracaoService {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
    private readonly mapeador: MapeadorIa,
  ) {}

  /** Lê o arquivo, reconhece de onde veio e guarda para a prévia. */
  async analisar(u: UsuarioLogado, d: { arquivo: string; conteudo: string; sistema?: string | null; tipo?: TipoMigracao | null }) {
    const bytes = Buffer.from(d.conteudo, 'base64');
    if (!bytes.length) throw new BadRequestException('O arquivo está vazio');
    let tabelas: Tabela[];
    try {
      tabelas = lerArquivo(d.arquivo, new Uint8Array(bytes));
    } catch (e) {
      throw new BadRequestException(e instanceof Error ? e.message : 'Não foi possível ler o arquivo');
    }
    tabelas = tabelas.filter((t) => t.cabecalho.length);
    if (!tabelas.length) throw new BadRequestException('O arquivo não tem nenhuma linha com dados');

    let valores: Partial<Importacao>;
    if (ehBackupVhsys(tabelas)) {
      valores = { origem: 'VHSYS', sistema: 'VHSYS', tabelas };
    } else {
      if (tabelas.length > 1) throw new BadRequestException('Este zip não é um backup do VHSYS. Envie uma planilha por vez (.csv ou .xlsx).');
      const t = tabelas[0];
      if (!t.linhas.length) throw new BadRequestException('A planilha só tem o título das colunas, sem dados');
      let tipo = d.tipo ?? null;
      let mapa: (string | null)[];
      let mapeadoPor = 'AUTOMATICO';
      let nota: string | null = null;
      let tipoItem: string | null = null;
      const ia = await this.mapeador.mapear(u, t, tipo, d.sistema ?? null);
      if (ia) {
        tipo = ia.tipo;
        mapa = limparMapeamento(tipo, ia.mapeamento, t.cabecalho.length);
        // O que a IA deixou de fora e o título resolve, entra pelo título.
        const titulos = mapearPorTitulos(tipo, t.cabecalho);
        titulos.forEach((c, i) => {
          if (c && mapa[i] === null && !mapa.includes(c)) mapa[i] = c;
        });
        mapeadoPor = 'IA';
        nota = ia.nota || null;
        tipoItem = ia.tipoItem;
      } else {
        tipo ??= adivinharTipo(t.cabecalho);
        mapa = mapearPorTitulos(tipo, t.cabecalho);
      }
      valores = { origem: 'PLANILHA', sistema: d.sistema ?? null, tipo, tabelas, mapeamento: mapa, mapeadoPor, notaIa: nota, tipoItem };
    }
    const [imp] = await this.dbs.comEmpresa(u.empresaId, (tx) =>
      tx
        .insert(importacoes)
        .values({ ...(valores as any), empresaId: u.empresaId, usuarioId: u.id, arquivo: d.arquivo.slice(0, 200) })
        .returning(),
    );
    return this.detalhar(u, imp.id, {});
  }

  /** Planilha: muda o tipo, o mapeamento das colunas ou o padrão produto/serviço. */
  async ajustar(u: UsuarioLogado, id: string, d: { tipo?: TipoMigracao; mapeamento?: (string | null)[]; tipoItem?: 'PRODUTO' | 'SERVICO'; excluir?: string[]; incluir?: string[] }, opcoes: OpcoesImportacao = {}) {
    await this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const imp = await this.carregar(tx, id);
      if (imp.status !== 'ANALISADA') throw new ConflictException('Esta importação já foi feita');
      // Desmarcar / remarcar linhas da prévia (planilha ou backup).
      if (d.excluir?.length || d.incluir?.length) {
        const fora = new Set(imp.excluidos);
        for (const k of d.excluir ?? []) fora.add(k);
        for (const k of d.incluir ?? []) fora.delete(k);
        await tx.update(importacoes).set({ excluidos: [...fora] }).where(eq(importacoes.id, id));
      }
      if (d.tipo === undefined && d.mapeamento === undefined && d.tipoItem === undefined) return;
      if (imp.origem !== 'PLANILHA') throw new BadRequestException('O backup do VHSYS é reconhecido sozinho: não há colunas para ajustar');
      const t = imp.tabelas![0];
      const tipo = d.tipo ?? (imp.tipo as TipoMigracao);
      let mapa = d.mapeamento ? limparMapeamento(tipo, d.mapeamento, t.cabecalho.length) : imp.mapeamento!;
      if (d.tipo && d.tipo !== imp.tipo && !d.mapeamento) mapa = mapearPorTitulos(tipo, t.cabecalho);
      await tx
        .update(importacoes)
        .set({ tipo, mapeamento: mapa, mapeadoPor: d.mapeamento ? 'MANUAL' : imp.mapeadoPor, ...(d.tipoItem ? { tipoItem: d.tipoItem } : {}), ...(tipo !== imp.tipo ? { excluidos: [] } : {}) })
        .where(eq(importacoes.id, id));
    });
    return this.detalhar(u, id, opcoes);
  }

  /** Tudo o que a tela precisa: colunas, exemplos, mapeamento e a prévia. */
  detalhar(u: UsuarioLogado, id: string, opcoes: OpcoesImportacao) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const imp = await this.carregar(tx, id);
      const base = {
        id: imp.id,
        origem: imp.origem,
        sistema: imp.sistema,
        arquivo: imp.arquivo,
        status: imp.status,
        tipo: imp.tipo,
        tipoItem: imp.tipoItem,
        mapeadoPor: imp.mapeadoPor,
        notaIa: imp.notaIa,
        resumo: imp.resumo,
        criadoEm: imp.criadoEm,
        importadaEm: imp.importadaEm,
        desfeitaEm: imp.desfeitaEm,
      };
      if (imp.status !== 'ANALISADA') return base;
      const planilha =
        imp.origem === 'PLANILHA'
          ? (() => {
              const t = imp.tabelas![0];
              const tipo = imp.tipo as TipoMigracao;
              return {
                cabecalho: t.cabecalho,
                amostra: t.linhas.slice(0, 5),
                totalLinhas: t.linhas.length,
                mapeamento: imp.mapeamento,
                campos: CAMPOS[tipo].map(({ id, rotulo, obrigatorio, dica }) => ({ id, rotulo, obrigatorio: !!obrigatorio, dica: dica ?? null })),
                faltando: camposFaltando(tipo, imp.mapeamento!),
              };
            })()
          : null;
      if (planilha?.faltando.length) return { ...base, planilha, previa: null };
      const plano = await planejar(tx, this.pacote(imp), { ...opcoes, excluidos: imp.excluidos });
      return { ...base, planilha, arquivos: imp.origem === 'VHSYS' ? imp.tabelas!.map((t) => ({ nome: t.nome, linhas: t.linhas.length })) : undefined, previa: previa(plano) };
    });
  }

  /** Grava tudo de uma vez (ou nada, se algo der errado no meio). */
  async importar(u: UsuarioLogado, id: string, opcoes: OpcoesImportacao) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      // Trava a importação: dois cliques em "Importar" não importam duas vezes.
      const [imp] = await tx.select().from(importacoes).where(eq(importacoes.id, id)).for('update');
      if (!imp) throw new NotFoundException('Importação não encontrada');
      if (imp.status !== 'ANALISADA') throw new ConflictException('Esta importação já foi feita');
      if (imp.origem === 'PLANILHA') {
        const falta = camposFaltando(imp.tipo as TipoMigracao, imp.mapeamento!);
        if (falta.length) throw new BadRequestException(`Escolha a coluna de: ${falta.join(', ')}`);
      }
      const plano = await planejar(tx, this.pacote(imp), { ...opcoes, excluidos: imp.excluidos });
      const criados = await executar(tx, plano, u, this.auditoria);
      const resumo = resumir(plano);
      // As planilhas lidas não ficam guardadas depois de importar: só o que foi criado.
      const [depois] = await tx
        .update(importacoes)
        .set({ status: 'IMPORTADA', criados, resumo, importadaEm: new Date(), tabelas: null })
        .where(eq(importacoes.id, id))
        .returning({ id: importacoes.id, status: importacoes.status, resumo: importacoes.resumo });
      await this.auditoria.registrar(tx, u, 'IMPORTAR', 'importacao', id, null, { arquivo: imp.arquivo, origem: imp.origem, resumo, total: criados.length });
      // Importação por partes: as etapas deixadas para depois viram uma nova importação, pronta para continuar.
      // O que entrou agora aparece nela como "já importado antes".
      let continuacao: string | null = null;
      if (imp.excluidos.some((k) => k.startsWith('etapa:'))) {
        const [nova] = await tx
          .insert(importacoes)
          .values({
            empresaId: u.empresaId, usuarioId: u.id, origem: imp.origem, sistema: imp.sistema, tipo: imp.tipo, arquivo: imp.arquivo, tabelas: imp.tabelas,
            mapeamento: imp.mapeamento, mapeadoPor: imp.mapeadoPor, notaIa: imp.notaIa, tipoItem: imp.tipoItem, excluidos: imp.excluidos.filter((k) => !k.startsWith('etapa:')),
          })
          .returning({ id: importacoes.id });
        continuacao = nova.id;
      }
      return { ...depois, total: criados.length, continuacao };
    });
  }

  /** A prévia numa planilha Excel (uma aba por etapa), para conferir antes de importar. */
  planilhaConferencia(u: UsuarioLogado, id: string, opcoes: OpcoesImportacao) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const imp = await this.carregar(tx, id);
      if (imp.status !== 'ANALISADA') throw new ConflictException('Esta importação já foi feita');
      if (imp.origem === 'PLANILHA') {
        const falta = camposFaltando(imp.tipo as TipoMigracao, imp.mapeamento!);
        if (falta.length) throw new BadRequestException(`Escolha a coluna de: ${falta.join(', ')}`);
      }
      const plano = await planejar(tx, this.pacote(imp), { ...opcoes, excluidos: imp.excluidos });
      const nome = `conferencia-${imp.arquivo.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '-').slice(0, 60)}.xlsx`;
      return { nome, conteudo: Buffer.from(escreverXlsx(abasConferencia(plano))) };
    });
  }

  /** Desfaz: inativa/cancela o que a importação criou (nada é apagado). */
  desfazer(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [imp] = await tx.select().from(importacoes).where(eq(importacoes.id, id)).for('update');
      if (!imp) throw new NotFoundException('Importação não encontrada');
      if (imp.status !== 'IMPORTADA') throw new ConflictException(imp.status === 'DESFEITA' ? 'Esta importação já foi desfeita' : 'Esta importação ainda não foi feita');
      const total = await desfazer(tx, imp.criados, u, this.auditoria);
      await tx.update(importacoes).set({ status: 'DESFEITA', desfeitaEm: new Date() }).where(eq(importacoes.id, id));
      await this.auditoria.registrar(tx, u, 'DESFAZER_IMPORTACAO', 'importacao', id, { status: 'IMPORTADA' }, { status: 'DESFEITA', total });
      return { ok: true, total };
    });
  }

  /** Abandona uma importação que não foi confirmada (apaga as planilhas guardadas). */
  descartar(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const imp = await this.carregar(tx, id);
      if (imp.status !== 'ANALISADA') throw new ConflictException('Esta importação já foi feita: use Desfazer');
      await tx.update(importacoes).set({ status: 'DESCARTADA', tabelas: null }).where(eq(importacoes.id, id));
      return { ok: true };
    });
  }

  historico(u: UsuarioLogado) {
    return this.dbs.comEmpresa(u.empresaId, (tx) =>
      tx
        .select({
          id: importacoes.id,
          origem: importacoes.origem,
          sistema: importacoes.sistema,
          tipo: importacoes.tipo,
          arquivo: importacoes.arquivo,
          status: importacoes.status,
          resumo: importacoes.resumo,
          criadoEm: importacoes.criadoEm,
          importadaEm: importacoes.importadaEm,
          desfeitaEm: importacoes.desfeitaEm,
        })
        .from(importacoes)
        .where(ne(importacoes.status, 'DESCARTADA'))
        .orderBy(desc(importacoes.criadoEm))
        .limit(50),
    );
  }

  private async carregar(tx: Tx, id: string) {
    const [imp] = await tx.select().from(importacoes).where(eq(importacoes.id, id));
    if (!imp) throw new NotFoundException('Importação não encontrada');
    return imp;
  }

  private pacote(imp: Importacao): Pacote {
    if (imp.origem === 'VHSYS') return converterVhsys(imp.tabelas!);
    return converterPlanilha(imp.tipo as TipoMigracao, imp.tabelas![0], imp.mapeamento!, { tipoItem: (imp.tipoItem as 'PRODUTO' | 'SERVICO') ?? undefined });
  }
}
