import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, SQL, sql } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { dividir, hoje } from '../common/datas';
import { datasFaturamento, validarMeio } from '../pagamento/pagamento';
import { DbService, Tx } from '../db/db.service';
import { auditoria, cobrancas, contasBancarias, contratos, empresas, itens, lancamentos, ordensServico, osAnexos, osItens, pessoas, usuarios } from '../db/schema';
import { CobrancaService } from '../financeiro/cobranca.service';
import { Agrupar, AlterarOs, CriarOs, Faturar, FiltroOs, NovoAnexo, StatusOs, TRANSICOES } from './os.schemas';

/** Tipos de imagem aceitos, reconhecidos pelos primeiros bytes (não confia no nome do arquivo). */
function tipoImagem(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}
const MAX_ANEXO = 5 * 1024 * 1024;
const MAX_ANEXOS_POR_OS = 30;

/** Soma dos itens menos o desconto. */
const subtotalOs = sql<string>`coalesce((select sum(round(i.quantidade * i.valor_unitario, 2)) from os_itens i where i.os_id = "ordens_servico"."id"), 0)::numeric(14,2)::text`;
const NOME_STATUS: Record<StatusOs, string> = {
  ABERTA: 'aberta',
  EM_ANDAMENTO: 'em andamento',
  AGUARDANDO: 'aguardando',
  CONCLUIDA: 'concluída',
  FATURADA: 'faturada',
  CANCELADA: 'cancelada',
  AGRUPADA: 'agrupada',
};
const PESO_PRIORIDADE = { BAIXA: 0, NORMAL: 1, ALTA: 2, URGENTE: 3 } as const;

@Injectable()
export class OsService {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
    private readonly cobranca: CobrancaService,
  ) {}

  listar(u: UsuarioLogado, f: FiltroOs) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const conds: SQL[] = [isNull(ordensServico.excluidaEm)];
      if (f.status === 'EM_ABERTO') conds.push(inArray(ordensServico.status, ['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO']));
      else if (f.status) conds.push(eq(ordensServico.status, f.status));
      if (f.clienteId) conds.push(eq(ordensServico.clienteId, f.clienteId));
      if (f.tecnicoId) conds.push(eq(ordensServico.tecnicoId, f.tecnicoId));
      if (f.busca) {
        const t = `%${f.busca}%`;
        const n = Number(f.busca.replace(/\D/g, ''));
        conds.push(or(ilike(ordensServico.solicitacao, t), ilike(ordensServico.equipamento, t), ilike(pessoas.nome, t), ilike(pessoas.nomeFantasia, t), ...(n ? [eq(ordensServico.numero, n)] : []))!);
      }
      const where = conds.length ? and(...conds) : undefined;
      const [{ total }] = await tx.select({ total: count() }).from(ordensServico).innerJoin(pessoas, eq(pessoas.id, ordensServico.clienteId)).where(where);
      const dados = await tx
        .select({
          id: ordensServico.id,
          numero: ordensServico.numero,
          status: ordensServico.status,
          prioridade: ordensServico.prioridade,
          solicitacao: ordensServico.solicitacao,
          equipamento: ordensServico.equipamento,
          dataAbertura: ordensServico.dataAbertura,
          previsao: ordensServico.previsao,
          criadoEm: ordensServico.criadoEm,
          tecnicoId: ordensServico.tecnicoId,
          total: sql<string>`(${subtotalOs}::numeric - ${ordensServico.desconto})::numeric(14,2)::text`,
          /** Tem peça/produto: pede NF-e além da NFS-e. */
          temProduto: sql<boolean>`exists(select 1 from os_itens i where i.os_id = "ordens_servico"."id" and i.tipo = 'PRODUTO')`,
          cliente: { id: pessoas.id, nome: pessoas.nome, nomeFantasia: pessoas.nomeFantasia },
        })
        .from(ordensServico)
        .innerJoin(pessoas, eq(pessoas.id, ordensServico.clienteId))
        .where(where)
        .orderBy(desc(ordensServico.numero))
        .limit(f.porPagina)
        .offset((f.pagina - 1) * f.porPagina);
      return { dados, total, pagina: f.pagina, porPagina: f.porPagina };
    });
  }

  /** Usuários ativos da empresa que podem ser técnicos (usuarios não tem RLS: filtro manual). */
  tecnicos(u: UsuarioLogado) {
    return this.dbs.db
      .select({ id: usuarios.id, nome: usuarios.nome })
      .from(usuarios)
      .where(and(eq(usuarios.empresaId, u.empresaId), eq(usuarios.ativo, true), inArray(usuarios.perfil, ['ADMIN', 'OPERACIONAL', 'FINANCEIRO'])))
      .orderBy(asc(usuarios.nome));
  }

  obter(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, (tx) => this.carregar(tx, id));
  }

  async carregar(tx: Tx, id: string) {
    const [o] = await tx.select({ os: ordensServico, subtotal: subtotalOs }).from(ordensServico).where(eq(ordensServico.id, id));
    if (!o || o.os.excluidaEm) throw new NotFoundException('Ordem de serviço não encontrada');
    const itensOs = await tx.select().from(osItens).where(eq(osItens.osId, id)).orderBy(asc(osItens.descricao));
    const [cliente] = await tx
      .select({ id: pessoas.id, nome: pessoas.nome, nomeFantasia: pessoas.nomeFantasia, documento: pessoas.documento, telefone: pessoas.telefone, email: pessoas.email })
      .from(pessoas)
      .where(eq(pessoas.id, o.os.clienteId));
    // usuarios não tem RLS: filtra pela empresa na mão.
    const [tecnico] = o.os.tecnicoId
      ? await tx.select({ id: usuarios.id, nome: usuarios.nome }).from(usuarios).where(and(eq(usuarios.id, o.os.tecnicoId), eq(usuarios.empresaId, o.os.empresaId)))
      : [];
    const faturamento = await tx
      .select({ id: lancamentos.id, valor: lancamentos.valor, vencimento: lancamentos.vencimento, status: lancamentos.status, descricao: lancamentos.descricao })
      .from(lancamentos)
      .where(and(eq(lancamentos.origem, 'OS'), eq(lancamentos.origemId, id)))
      .orderBy(asc(lancamentos.vencimento));
    const historico = await tx
      .select({ acao: auditoria.acao, depois: auditoria.depois, criadoEm: auditoria.criadoEm, usuarioId: auditoria.usuarioId })
      .from(auditoria)
      .where(and(eq(auditoria.entidade, 'os'), eq(auditoria.entidadeId, id)))
      .orderBy(asc(auditoria.criadoEm));
    const anexos = await tx
      .select({ id: osAnexos.id, nome: osAnexos.nome, tipoConteudo: osAnexos.tipoConteudo, tamanho: osAnexos.tamanho, criadoEm: osAnexos.criadoEm })
      .from(osAnexos)
      .where(eq(osAnexos.osId, id))
      .orderBy(asc(osAnexos.criadoEm));
    // Ligações do agrupamento: em qual OS esta entrou, e quais OS esta junta.
    const [agrupadaNa] = o.os.agrupadaNaOsId
      ? await tx.select({ id: ordensServico.id, numero: ordensServico.numero }).from(ordensServico).where(eq(ordensServico.id, o.os.agrupadaNaOsId))
      : [];
    const agrupadas = await tx
      .select({ id: ordensServico.id, numero: ordensServico.numero })
      .from(ordensServico)
      .where(eq(ordensServico.agrupadaNaOsId, id))
      .orderBy(asc(ordensServico.numero));
    const soma = (tipo: string) => itensOs.filter((i) => i.tipo === tipo).reduce((s, i) => s + Math.round(Number(i.quantidade) * Number(i.valorUnitario) * 100), 0) / 100;
    const total = (Number(o.subtotal) - Number(o.os.desconto)).toFixed(2);
    return {
      ...o.os,
      subtotal: o.subtotal,
      totalServicos: soma('SERVICO').toFixed(2),
      totalProdutos: soma('PRODUTO').toFixed(2),
      total,
      itens: itensOs,
      cliente,
      tecnico: tecnico ?? null,
      faturamento,
      historico,
      anexos,
      agrupadaNa: agrupadaNa ?? null,
      agrupadas,
    };
  }

  criar(u: UsuarioLogado, d: CriarOs) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      await this.validar(tx, u, d.clienteId, d);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('os_numero:' || ${u.empresaId}))`);
      const [{ ultimo }] = await tx.select({ ultimo: sql<number>`coalesce(max(${ordensServico.numero}), 0)::int` }).from(ordensServico);
      const { itens: itensD, agruparIds, ...campos } = d;
      // Garantia em branco: usa a garantia padrão da empresa.
      if (campos.garantiaDias === undefined) {
        const [e] = await tx.select({ g: empresas.garantiaPadraoDias }).from(empresas);
        campos.garantiaDias = e?.g ?? null;
      }
      const [o] = await tx
        .insert(ordensServico)
        .values({ ...campos, numero: ultimo + 1, empresaId: u.empresaId })
        .returning();
      await this.gravarItens(tx, u.empresaId, o.id, itensD);
      const agrupa = agruparIds?.length ? await this.agruparNaNova(tx, u, o, agruparIds) : undefined;
      await this.auditoria.registrar(tx, u, 'CRIAR', 'os', o.id, null, { numero: o.numero, status: o.status, itens: itensD.length, ...(agrupa ? { agrupa } : {}) });
      return this.carregar(tx, o.id);
    });
  }

  alterar(u: UsuarioLogado, id: string, d: AlterarOs) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(ordensServico).where(eq(ordensServico.id, id)).for('update');
      if (!antes) throw new NotFoundException('Ordem de serviço não encontrada');
      if (antes.status === 'FATURADA' || antes.status === 'CANCELADA' || antes.status === 'AGRUPADA') throw new BadRequestException(`OS ${NOME_STATUS[antes.status]} não pode ser alterada`);
      await this.validar(tx, u, antes.clienteId, d);
      const { itens: itensD, ...campos } = d;
      const [depois] = await tx
        .update(ordensServico)
        .set({ ...campos, atualizadoEm: new Date() })
        .where(eq(ordensServico.id, id))
        .returning();
      if (itensD) {
        await tx.delete(osItens).where(eq(osItens.osId, id));
        await this.gravarItens(tx, u.empresaId, id, itensD);
      }
      await this.auditoria.registrar(tx, u, 'ALTERAR', 'os', id, antes, depois);
      return this.carregar(tx, id);
    });
  }

  mudarStatus(u: UsuarioLogado, id: string, status: StatusOs) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(ordensServico).where(eq(ordensServico.id, id)).for('update');
      if (!antes) throw new NotFoundException('Ordem de serviço não encontrada');
      if (antes.status === status) return this.carregar(tx, id);
      if (!TRANSICOES[antes.status].includes(status)) throw new BadRequestException(`Não dá para passar de ${NOME_STATUS[antes.status]} para ${NOME_STATUS[status]}`);
      await tx
        .update(ordensServico)
        .set({ status, concluidaEm: status === 'CONCLUIDA' ? new Date() : antes.concluidaEm, atualizadoEm: new Date() })
        .where(eq(ordensServico.id, id));
      await this.auditoria.registrar(tx, u, status === 'CANCELADA' ? 'CANCELAR' : 'ALTERAR', 'os', id, { status: antes.status }, { status });
      return this.carregar(tx, id);
    });
  }

  /**
   * Fatura uma OS concluída: gera as contas a receber (à vista ou parceladas) e,
   * se pedido, já emite o boleto/Pix.
   */
  async faturar(u: UsuarioLogado, id: string, d: Faturar) {
    const criados = await this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const o = await this.carregar(tx, id);
      await tx.select({ id: ordensServico.id }).from(ordensServico).where(eq(ordensServico.id, id)).for('update');
      if (o.status !== 'CONCLUIDA') throw new BadRequestException('Conclua a OS antes de faturar');
      if (Number(o.total) <= 0) throw new BadRequestException('OS sem valor a cobrar');
      if (d.contaBancariaId) {
        const [c] = await tx.select({ id: contasBancarias.id }).from(contasBancarias).where(eq(contasBancarias.id, d.contaBancariaId));
        if (!c) throw new BadRequestException('Conta bancária não encontrada');
      }
      const datas = datasFaturamento(d);
      const valores = dividir(o.total, datas.length);
      const ids: string[] = [];
      for (let i = 0; i < datas.length; i++) {
        const [l] = await tx
          .insert(lancamentos)
          .values({
            empresaId: u.empresaId,
            tipo: 'RECEBER',
            origem: 'OS',
            origemId: id,
            pessoaId: o.clienteId,
            descricao: `OS ${o.numero}${datas.length > 1 ? ` (${i + 1}/${datas.length})` : ''}`,
            valor: valores[i],
            vencimento: datas[i],
            categoria: 'Serviços avulsos',
            contaBancariaId: d.contaBancariaId ?? null,
            parcela: datas.length > 1 ? i + 1 : null,
            totalParcelas: datas.length > 1 ? datas.length : null,
          })
          .returning();
        await this.auditoria.registrar(tx, u, 'CRIAR', 'lancamento', l.id, null, l);
        ids.push(l.id);
      }
      await tx.update(ordensServico).set({ status: 'FATURADA', atualizadoEm: new Date() }).where(eq(ordensServico.id, id));
      await this.auditoria.registrar(tx, u, 'ALTERAR', 'os', id, { status: 'CONCLUIDA' }, { status: 'FATURADA', total: o.total, parcelas: datas.length });
      return ids;
    });
    // A emissão fala com o banco: fica fora da transação, como na rotina de cobrança.
    const cobrancas = [];
    if (d.emitirCobranca) for (const lid of criados) cobrancas.push(await this.cobranca.emitir(u, lid, d.contaBancariaId));
    return { ...(await this.obter(u, id)), cobrancas };
  }

  /**
   * Desfaz o faturamento: cancela as contas a receber (e os boletos/Pix ainda vivos no banco)
   * e a OS volta para concluída. Se o cliente já pagou alguma parcela, o recebimento
   * precisa ser estornado no Financeiro antes.
   */
  estornar(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [o] = await tx.select().from(ordensServico).where(eq(ordensServico.id, id)).for('update');
      if (!o || o.excluidaEm) throw new NotFoundException('Ordem de serviço não encontrada');
      if (o.status !== 'FATURADA') throw new BadRequestException('Só dá para estornar OS faturada');
      const contas = await tx.select().from(lancamentos).where(and(eq(lancamentos.origem, 'OS'), eq(lancamentos.origemId, id)));
      const pagas = contas.filter((l) => l.status === 'PAGO');
      if (pagas.length) throw new BadRequestException(`O cliente já pagou ${pagas.length} parcela(s) desta OS: estorne o recebimento em Contas a receber antes`);
      for (const l of contas.filter((x) => x.status === 'ABERTO')) {
        const [depois] = await tx.update(lancamentos).set({ status: 'CANCELADO', atualizadoEm: new Date() }).where(eq(lancamentos.id, l.id)).returning();
        await this.auditoria.registrar(tx, u, 'CANCELAR', 'lancamento', l.id, l, depois);
        const vivas = await tx.select().from(cobrancas).where(and(eq(cobrancas.lancamentoId, l.id), inArray(cobrancas.status, ['PENDENTE', 'EMITIDA'])));
        for (const c of vivas) await this.cobranca.cancelarCobranca(tx, u, c);
      }
      await this.cobranca.atualizarSituacaoCliente(tx, u, o.clienteId, hoje());
      await tx.update(ordensServico).set({ status: 'CONCLUIDA', atualizadoEm: new Date() }).where(eq(ordensServico.id, id));
      await this.auditoria.registrar(tx, u, 'ESTORNAR', 'os', id, { status: 'FATURADA' }, { status: 'CONCLUIDA', contasCanceladas: contas.length });
      return this.carregar(tx, id);
    });
  }

  /**
   * Agrupamento em dois passos: a prévia monta a OS nova (sem gravar nada) para o usuário
   * revisar na tela; só quando ele salva (criar com agruparIds) as originais viram "agrupada".
   */
  private async juntarOs(tx: Tx, ids: string[], travar: boolean) {
    const q = tx.select().from(ordensServico).where(inArray(ordensServico.id, ids)).orderBy(asc(ordensServico.numero));
    const lista = travar ? await q.for('update') : await q;
    const vivas = lista.filter((o) => !o.excluidaEm);
    if (vivas.length !== ids.length) throw new NotFoundException('Ordem de serviço não encontrada');
    if (new Set(vivas.map((o) => o.clienteId)).size > 1) throw new BadRequestException('Só dá para agrupar OS do mesmo cliente');
    const travada = vivas.find((o) => !['ABERTA', 'EM_ANDAMENTO', 'AGUARDANDO', 'CONCLUIDA'].includes(o.status));
    if (travada) throw new BadRequestException(`A OS ${travada.numero} está ${NOME_STATUS[travada.status]}: só dá para agrupar OS em aberto ou concluídas`);

    const unicos = <T>(l: (T | null | undefined)[]) => [...new Set(l.filter((x): x is T => x != null && x !== ''))];
    /** Texto de cada OS com o número na frente; se for tudo igual, fica um só. */
    const juntar = (pegar: (o: (typeof vivas)[number]) => string | null) => {
      const textos = vivas.map((o) => ({ n: o.numero, t: pegar(o)?.trim() })).filter((x) => x.t);
      if (!textos.length) return null;
      if (new Set(textos.map((x) => x.t)).size === 1) return textos[0].t!;
      return textos.map((x) => `OS ${x.n}: ${x.t}`).join('\n');
    };
    const igual = <T>(l: T[]) => (new Set(l).size === 1 ? l[0] : null);
    const extras: Record<string, string> = {};
    for (const chave of new Set(vivas.flatMap((o) => Object.keys(o.observacoesExtras ?? {})))) {
      const v = juntar((o) => o.observacoesExtras?.[chave] ?? null);
      if (v) extras[chave] = v;
    }
    const numeros = vivas.map((o) => o.numero);
    const desconto = vivas.reduce((t, o) => t + Math.round(Number(o.desconto) * 100), 0) / 100;
    const itensOs = await tx.select().from(osItens).where(inArray(osItens.osId, ids));
    const posicao = new Map(vivas.map((o, i) => [o.id, i]));
    itensOs.sort((x, y) => posicao.get(x.osId)! - posicao.get(y.osId)!);
    const [{ fotos }] = await tx.select({ fotos: count() }).from(osAnexos).where(inArray(osAnexos.osId, ids));
    return {
      vivas,
      fotos,
      dados: {
        clienteId: vivas[0].clienteId,
        contratoId: igual(vivas.map((o) => o.contratoId)),
        prioridade: vivas.reduce((p, o) => (PESO_PRIORIDADE[o.prioridade] > PESO_PRIORIDADE[p] ? o.prioridade : p), vivas[0].prioridade),
        solicitacao: juntar((o) => o.solicitacao) ?? `Agrupamento das OS ${numeros.join(', ')}`,
        solucao: juntar((o) => o.solucao),
        tecnicoId: igual(vivas.map((o) => o.tecnicoId)) ?? unicos(vivas.map((o) => o.tecnicoId))[0] ?? null,
        previsao: unicos(vivas.map((o) => o.previsao)).sort().pop() ?? null,
        condicaoPagamento: unicos(vivas.map((o) => o.condicaoPagamento?.trim())).join(' / ').slice(0, 200) || null,
        meioPagamentoId: igual(vivas.map((o) => o.meioPagamentoId)),
        garantiaDias: vivas.reduce<number | null>((g, o) => (o.garantiaDias != null && (g == null || o.garantiaDias > g) ? o.garantiaDias : g), null),
        equipamento: unicos(vivas.flatMap((o) => (o.equipamento ?? '').split('\n').map((l) => l.trim()))).join('\n') || null,
        observacoesExtras: extras,
        desconto: desconto.toFixed(2),
        observacoes: [`Agrupa as OS ${numeros.join(', ')}.`, juntar((o) => o.observacoes)].filter(Boolean).join('\n'),
        itens: itensOs.map((i) => ({ itemId: i.itemId, tipo: i.tipo, descricao: i.descricao, quantidade: i.quantidade, valorUnitario: i.valorUnitario })),
      },
    };
  }

  /** Monta a OS nova do agrupamento para a tela, sem gravar nada. */
  previaAgrupamento(u: UsuarioLogado, d: Agrupar) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const { vivas, dados, fotos } = await this.juntarOs(tx, d.ids, false);
      return { ...dados, fotos, agrupa: vivas.map((o) => ({ id: o.id, numero: o.numero, status: o.status })) };
    });
  }

  /** Grava o agrupamento junto com a OS nova (chamado dentro do criar). */
  private async agruparNaNova(tx: Tx, u: UsuarioLogado, nova: typeof ordensServico.$inferSelect, ids: string[]) {
    const { vivas } = await this.juntarOs(tx, ids, true);
    if (vivas[0].clienteId !== nova.clienteId) throw new BadRequestException('A OS nova precisa ser do mesmo cliente das OS agrupadas');
    // Fotos: copia para a OS nova (as originais continuam com as delas).
    await tx.execute(sql`
      insert into os_anexos (empresa_id, os_id, nome, tipo_conteudo, tamanho, conteudo, usuario_id, criado_em)
      select empresa_id, ${nova.id}, nome, tipo_conteudo, tamanho, conteudo, usuario_id, criado_em
        from os_anexos where os_id in (${sql.join(ids.map((x) => sql`${x}::uuid`), sql`, `)})`);
    for (const o of vivas) {
      await tx
        .update(ordensServico)
        .set({ status: 'AGRUPADA', statusAntesAgrupar: o.status, agrupadaNaOsId: nova.id, atualizadoEm: new Date() })
        .where(eq(ordensServico.id, o.id));
      await this.auditoria.registrar(tx, u, 'AGRUPAR', 'os', o.id, { status: o.status }, { status: 'AGRUPADA', osNova: nova.numero });
    }
    // Todas já estavam concluídas: a nova já nasce pronta para faturar.
    if (vivas.every((o) => o.status === 'CONCLUIDA'))
      await tx.update(ordensServico).set({ status: 'CONCLUIDA', concluidaEm: new Date() }).where(eq(ordensServico.id, nova.id));
    return vivas.map((o) => o.numero);
  }

  /**
   * Desfaz o agrupamento: as OS originais voltam para a situação que tinham e a OS nova
   * é cancelada (fica no histórico). OS nova faturada precisa ser estornada antes.
   */
  desagrupar(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [nova] = await tx.select().from(ordensServico).where(eq(ordensServico.id, id)).for('update');
      if (!nova || nova.excluidaEm) throw new NotFoundException('Ordem de serviço não encontrada');
      const originais = await tx.select().from(ordensServico).where(eq(ordensServico.agrupadaNaOsId, id)).for('update');
      if (!originais.length) throw new BadRequestException('Esta OS não é um agrupamento');
      if (nova.status === 'FATURADA') throw new BadRequestException('OS faturada: estorne o faturamento antes de desfazer o agrupamento');
      for (const o of originais) {
        const volta: StatusOs = o.statusAntesAgrupar ?? (o.concluidaEm ? 'CONCLUIDA' : 'ABERTA');
        await tx.update(ordensServico).set({ status: volta, statusAntesAgrupar: null, agrupadaNaOsId: null, atualizadoEm: new Date() }).where(eq(ordensServico.id, o.id));
        await this.auditoria.registrar(tx, u, 'DESAGRUPAR', 'os', o.id, { status: 'AGRUPADA', osNova: nova.numero }, { status: volta });
      }
      await tx.update(ordensServico).set({ status: 'CANCELADA', atualizadoEm: new Date() }).where(eq(ordensServico.id, id));
      await this.auditoria.registrar(tx, u, 'DESAGRUPAR', 'os', id, { status: nova.status }, { status: 'CANCELADA', devolvidas: originais.map((o) => o.numero) });
      return { ok: true, devolvidas: originais.map((o) => ({ id: o.id, numero: o.numero })) };
    });
  }

  /** Tira a OS das listas (fica guardada no banco e na auditoria). OS faturada precisa ser estornada antes. */
  excluir(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [o] = await tx.select().from(ordensServico).where(eq(ordensServico.id, id)).for('update');
      if (!o || o.excluidaEm) throw new NotFoundException('Ordem de serviço não encontrada');
      if (o.status === 'FATURADA') throw new BadRequestException('OS faturada: estorne o faturamento antes de excluir');
      await tx.update(ordensServico).set({ excluidaEm: new Date(), atualizadoEm: new Date() }).where(eq(ordensServico.id, id));
      await this.auditoria.registrar(tx, u, 'EXCLUIR', 'os', id, { numero: o.numero, status: o.status }, { excluida: true });
      return { ok: true };
    });
  }

  /** Guarda uma foto na OS (a tela já reduz a imagem antes de enviar). */
  adicionarAnexo(u: UsuarioLogado, osId: string, d: NovoAnexo) {
    const conteudo = Buffer.from(d.conteudoBase64.replace(/^data:[^,]*,/, ''), 'base64');
    if (!conteudo.length) throw new BadRequestException('Imagem vazia');
    if (conteudo.length > MAX_ANEXO) throw new BadRequestException('Imagem grande demais (máx. 5 MB)');
    const tipo = tipoImagem(conteudo);
    if (!tipo) throw new BadRequestException('Envie uma imagem JPG, PNG ou WEBP');
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [o] = await tx.select({ id: ordensServico.id }).from(ordensServico).where(eq(ordensServico.id, osId)).for('update');
      if (!o) throw new NotFoundException('Ordem de serviço não encontrada');
      const [{ qtde }] = await tx.select({ qtde: count() }).from(osAnexos).where(eq(osAnexos.osId, osId));
      if (qtde >= MAX_ANEXOS_POR_OS) throw new BadRequestException(`Limite de ${MAX_ANEXOS_POR_OS} imagens por OS`);
      const [a] = await tx
        .insert(osAnexos)
        .values({ empresaId: u.empresaId, osId, nome: d.nome, tipoConteudo: tipo, tamanho: conteudo.length, conteudo, usuarioId: u.id })
        .returning({ id: osAnexos.id, nome: osAnexos.nome, tipoConteudo: osAnexos.tipoConteudo, tamanho: osAnexos.tamanho, criadoEm: osAnexos.criadoEm });
      await this.auditoria.registrar(tx, u, 'CRIAR', 'os_anexo', a.id, null, { osId, nome: a.nome, tamanho: a.tamanho });
      return a;
    });
  }

  obterAnexo(u: UsuarioLogado, osId: string, anexoId: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [a] = await tx.select().from(osAnexos).where(and(eq(osAnexos.id, anexoId), eq(osAnexos.osId, osId)));
      if (!a) throw new NotFoundException('Imagem não encontrada');
      return a;
    });
  }

  removerAnexo(u: UsuarioLogado, osId: string, anexoId: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [a] = await tx
        .delete(osAnexos)
        .where(and(eq(osAnexos.id, anexoId), eq(osAnexos.osId, osId)))
        .returning({ id: osAnexos.id, nome: osAnexos.nome, tamanho: osAnexos.tamanho });
      if (!a) throw new NotFoundException('Imagem não encontrada');
      await this.auditoria.registrar(tx, u, 'REMOVER', 'os_anexo', a.id, { osId, nome: a.nome, tamanho: a.tamanho }, null);
      return { ok: true };
    });
  }

  private async validar(tx: Tx, u: UsuarioLogado, clienteId: string, d: Partial<CriarOs>) {
    // Meio de pagamento escolhido: as datas saem dele (as do calendário deixam de valer).
    if (await validarMeio(tx, d.meioPagamentoId)) d.vencimentos = null;
    const [c] = await tx.select({ id: pessoas.id, ehCliente: pessoas.ehCliente }).from(pessoas).where(eq(pessoas.id, clienteId));
    if (!c) throw new BadRequestException('Cliente não encontrado');
    if (d.contratoId) {
      const [k] = await tx.select({ clienteId: contratos.clienteId }).from(contratos).where(eq(contratos.id, d.contratoId));
      if (!k || k.clienteId !== clienteId) throw new BadRequestException('Contrato não é deste cliente');
    }
    if (d.tecnicoId) {
      const [t] = await tx.select({ id: usuarios.id }).from(usuarios).where(and(eq(usuarios.id, d.tecnicoId), eq(usuarios.empresaId, u.empresaId), eq(usuarios.ativo, true)));
      if (!t) throw new BadRequestException('Técnico não encontrado');
    }
    const ids = (d.itens ?? []).map((i) => i.itemId).filter((x): x is string => !!x);
    if (ids.length) {
      const achados = await tx.select({ id: itens.id }).from(itens).where(inArray(itens.id, ids));
      if (achados.length !== new Set(ids).size) throw new BadRequestException('Item do catálogo não encontrado');
    }
  }

  private async gravarItens(tx: Tx, empresaId: string, osId: string, lista: CriarOs['itens']) {
    if (lista.length) await tx.insert(osItens).values(lista.map((i) => ({ ...i, empresaId, osId })));
  }
}
