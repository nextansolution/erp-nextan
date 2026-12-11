import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, gte, ilike, lt, ne, or, SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { DIAS_SEMANA, hoje, instante, noFuso, somarDias } from '../common/datas';
import { DbService, Tx } from '../db/db.service';
import { compromissos, pessoas, usuarios } from '../db/schema';
import { CompromissoEntrada, FiltroAgenda, Remarcar } from './agenda.schemas';

export type Compromisso = typeof compromissos.$inferSelect;

/** Aviso padrão: meia hora antes. */
export const AVISO_PADRAO = 30;
/** Duração quando não se diz a hora de término. */
const DURACAO_PADRAO_MIN = 60;
/** Compromisso de dia inteiro: o aviso conta a partir das 8h. */
const HORA_BASE_DIA_INTEIRO = '08:00';

const dataBr = (d: string) => d.split('-').reverse().join('/');

/** "quinta-feira, 10/12 às 10:00" (ou "o dia todo"). */
export function quando(c: Pick<Compromisso, 'inicio' | 'fim' | 'diaInteiro'>, comAno = false) {
  const i = noFuso(c.inicio);
  const dia = `${DIAS_SEMANA[i.diaSemana]}, ${dataBr(i.data).slice(0, comAno ? 10 : 5)}`;
  if (c.diaInteiro) return `${dia}, o dia todo`;
  return `${dia}, ${i.hora} às ${noFuso(c.fim).hora}`;
}

/** "30 min antes", "1 h antes", "1 dia antes", "na hora". */
export function textoAviso(min: number | null) {
  if (min === null) return 'sem aviso';
  if (min === 0) return 'na hora';
  if (min % 1440 === 0) return `${min / 1440} dia${min > 1440 ? 's' : ''} antes`;
  if (min % 60 === 0) return `${min / 60} h antes`;
  return `${min} min antes`;
}

/** Horários de início, fim e aviso a partir do que a pessoa escolheu. */
export function calcularHorarios(d: { data: string; horaInicio?: string | null; horaFim?: string | null; diaInteiro?: boolean; avisoMinutos?: number | null }, agora = new Date()) {
  let inicio: Date;
  let fim: Date;
  let baseAviso: Date;
  if (d.diaInteiro) {
    inicio = instante(d.data, '00:00');
    fim = instante(somarDias(d.data, 1), '00:00');
    baseAviso = instante(d.data, HORA_BASE_DIA_INTEIRO);
  } else {
    inicio = instante(d.data, d.horaInicio!);
    fim = d.horaFim ? instante(d.data, d.horaFim) : new Date(inicio.getTime() + DURACAO_PADRAO_MIN * 60_000);
    baseAviso = inicio;
  }
  const avisoMinutos = d.avisoMinutos === undefined ? AVISO_PADRAO : d.avisoMinutos;
  let avisoEm: Date | null = null;
  if (avisoMinutos !== null && baseAviso.getTime() > agora.getTime()) {
    // Marcou em cima da hora (ex.: daqui a 10 min com aviso de 30): avisa já.
    avisoEm = new Date(Math.max(baseAviso.getTime() - avisoMinutos * 60_000, agora.getTime()));
  }
  return { inicio, fim, avisoMinutos, avisoEm };
}

/**
 * Agenda da empresa. Todos da empresa veem a agenda de todos (é uma equipe);
 * marcar, mudar e desmarcar é para quem não é só consulta (LEITURA).
 */
@Injectable()
export class AgendaService {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Usuários ativos da empresa (para escolher o responsável). `usuarios` não tem RLS: filtra pela empresa aqui. */
  async responsaveis(empresaId: string) {
    return this.dbs.db
      .select({ id: usuarios.id, nome: usuarios.nome, whatsapp: usuarios.whatsapp })
      .from(usuarios)
      .where(and(eq(usuarios.empresaId, empresaId), eq(usuarios.ativo, true)))
      .orderBy(asc(usuarios.nome))
      .then((l) => l.map((x) => ({ id: x.id, nome: x.nome, temWhatsapp: !!x.whatsapp })));
  }

  async responsavel(empresaId: string, id: string) {
    const [r] = await this.dbs.db
      .select({ id: usuarios.id, nome: usuarios.nome, whatsapp: usuarios.whatsapp })
      .from(usuarios)
      .where(and(eq(usuarios.id, id), eq(usuarios.empresaId, empresaId), eq(usuarios.ativo, true)));
    if (!r) throw new BadRequestException('Responsável não encontrado entre os usuários ativos');
    return r;
  }

  listar(u: UsuarioLogado, f: FiltroAgenda) {
    const de = f.de ?? hoje();
    const ate = f.ate ?? somarDias(de, 6);
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const resp = alias(usuarios, 'resp');
      const conds: SQL[] = [gte(compromissos.inicio, instante(de)), lt(compromissos.inicio, instante(somarDias(ate, 1)))];
      if (!f.incluirCancelados) conds.push(ne(compromissos.status, 'CANCELADO'));
      if (f.responsavelId) conds.push(eq(compromissos.responsavelId, f.responsavelId));
      if (f.pessoaId) conds.push(eq(compromissos.pessoaId, f.pessoaId));
      if (f.busca) {
        const t = `%${f.busca}%`;
        conds.push(or(ilike(compromissos.titulo, t), ilike(compromissos.local, t), ilike(pessoas.nome, t), ilike(pessoas.nomeFantasia, t))!);
      }
      const linhas = await tx
        .select({ c: compromissos, responsavel: resp.nome, pessoa: pessoas.nome, pessoaFantasia: pessoas.nomeFantasia })
        .from(compromissos)
        .innerJoin(resp, eq(resp.id, compromissos.responsavelId))
        .leftJoin(pessoas, eq(pessoas.id, compromissos.pessoaId))
        .where(and(...conds))
        .orderBy(asc(compromissos.inicio))
        .limit(500);
      return { de, ate, dados: linhas.map((l) => this.paraTela(l.c, l.responsavel, l.pessoaFantasia || l.pessoa)) };
    });
  }

  async obter(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [l] = await tx
        .select({ c: compromissos, responsavel: usuarios.nome, pessoa: pessoas.nome, pessoaFantasia: pessoas.nomeFantasia })
        .from(compromissos)
        .innerJoin(usuarios, eq(usuarios.id, compromissos.responsavelId))
        .leftJoin(pessoas, eq(pessoas.id, compromissos.pessoaId))
        .where(eq(compromissos.id, id));
      if (!l) throw new NotFoundException('Compromisso não encontrado');
      return this.paraTela(l.c, l.responsavel, l.pessoaFantasia || l.pessoa);
    });
  }

  /** Data e horas já no fuso de Brasília, para a tela e o assistente não precisarem converter. */
  paraTela(c: Compromisso, responsavel: string | null, pessoa: string | null) {
    const i = noFuso(c.inicio);
    const f = noFuso(c.fim);
    return {
      ...c,
      data: i.data,
      horaInicio: c.diaInteiro ? null : i.hora,
      horaFim: c.diaInteiro ? null : f.hora,
      quando: quando(c, true),
      responsavel,
      pessoa,
    };
  }

  async criar(u: UsuarioLogado, d: CompromissoEntrada) {
    this.podeEscrever(u);
    const responsavelId = d.responsavelId ?? u.id;
    await this.responsavel(u.empresaId, responsavelId);
    const h = calcularHorarios(d);
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      if (d.pessoaId) await this.conferirPessoa(tx, d.pessoaId);
      const [c] = await tx
        .insert(compromissos)
        .values({
          empresaId: u.empresaId,
          titulo: d.titulo,
          descricao: d.descricao,
          local: d.local,
          inicio: h.inicio,
          fim: h.fim,
          diaInteiro: d.diaInteiro,
          responsavelId,
          pessoaId: d.pessoaId ?? null,
          avisoMinutos: h.avisoMinutos,
          avisoEm: h.avisoEm,
          origem: d.origem,
          criadoPor: u.id,
        })
        .returning();
      await this.auditoria.registrar(tx, u, 'CRIAR', 'compromisso', c.id, null, c);
      return c;
    });
  }

  async alterar(u: UsuarioLogado, id: string, d: CompromissoEntrada) {
    this.podeEscrever(u);
    const responsavelId = d.responsavelId ?? u.id;
    await this.responsavel(u.empresaId, responsavelId);
    const h = calcularHorarios(d);
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const antes = await this.travar(tx, id);
      if (antes.status === 'CANCELADO') throw new BadRequestException('Este compromisso foi desmarcado');
      if (d.pessoaId) await this.conferirPessoa(tx, d.pessoaId);
      // Mudou o horário, o aviso ou quem vai: o aviso sai de novo.
      const refazerAviso =
        antes.inicio.getTime() !== h.inicio.getTime() || antes.avisoMinutos !== h.avisoMinutos || antes.responsavelId !== responsavelId || antes.diaInteiro !== d.diaInteiro;
      const [depois] = await tx
        .update(compromissos)
        .set({
          titulo: d.titulo,
          descricao: d.descricao,
          local: d.local,
          inicio: h.inicio,
          fim: h.fim,
          diaInteiro: d.diaInteiro,
          responsavelId,
          pessoaId: d.pessoaId ?? null,
          avisoMinutos: h.avisoMinutos,
          ...(refazerAviso ? { avisoEm: h.avisoEm, avisoEnviadoEm: null, avisoErro: null } : {}),
          atualizadoEm: new Date(),
        })
        .where(eq(compromissos.id, id))
        .returning();
      await this.auditoria.registrar(tx, u, 'ALTERAR', 'compromisso', id, antes, depois);
      return depois;
    });
  }

  /** Muda só o dia/horário, mantendo a duração quando a hora de término não vem. */
  async remarcar(u: UsuarioLogado, id: string, d: Remarcar) {
    const atual = await this.obter(u, id);
    const duracao = atual.fim.getTime() - atual.inicio.getTime();
    const diaInteiro = !d.horaInicio;
    let horaFim = d.horaFim ?? null;
    if (!diaInteiro && !horaFim && !atual.diaInteiro) {
      const fim = noFuso(new Date(instante(d.data, d.horaInicio!).getTime() + duracao));
      horaFim = fim.data === d.data ? fim.hora : null;
    }
    return this.alterar(u, id, {
      titulo: atual.titulo,
      data: d.data,
      horaInicio: d.horaInicio ?? null,
      horaFim,
      diaInteiro,
      responsavelId: atual.responsavelId,
      pessoaId: atual.pessoaId,
      local: atual.local,
      descricao: atual.descricao,
      avisoMinutos: atual.avisoMinutos,
      origem: 'TELA',
    });
  }

  async mudarStatus(u: UsuarioLogado, id: string, status: 'CONCLUIDO' | 'CANCELADO') {
    this.podeEscrever(u);
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const antes = await this.travar(tx, id);
      if (antes.status === status) return antes;
      if (antes.status === 'CANCELADO') throw new BadRequestException('Este compromisso já foi desmarcado');
      const [depois] = await tx.update(compromissos).set({ status, atualizadoEm: new Date() }).where(eq(compromissos.id, id)).returning();
      await this.auditoria.registrar(tx, u, status === 'CANCELADO' ? 'CANCELAR' : 'ALTERAR', 'compromisso', id, antes, depois);
      return depois;
    });
  }

  private podeEscrever(u: UsuarioLogado) {
    if (u.perfil === 'LEITURA') throw new ForbiddenException('Seu perfil não tem acesso a esta função');
  }

  private async travar(tx: Tx, id: string) {
    const [c] = await tx.select().from(compromissos).where(eq(compromissos.id, id)).for('update');
    if (!c) throw new NotFoundException('Compromisso não encontrado');
    return c;
  }

  private async conferirPessoa(tx: Tx, id: string) {
    const [p] = await tx.select({ id: pessoas.id }).from(pessoas).where(eq(pessoas.id, id));
    if (!p) throw new BadRequestException('Cliente não encontrado');
  }
}
