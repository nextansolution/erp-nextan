import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, eq, ilike, or, SQL } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { somenteDigitos } from '../common/documento';
import { DbService } from '../db/db.service';
import { contasBancarias, pessoas } from '../db/schema';
import type { Tx } from '../db/db.service';
import type { AlterarPessoa, CriarPessoa, FiltroPessoas } from './pessoas.schemas';

const ehDuplicado = (e: any) => e?.cause?.code === '23505' || e?.code === '23505';

/** Converte o campo `whatsappOptin` (sim/não) nos campos gravados (data e origem). */
function dadosOptin(d: { whatsappOptin?: boolean; whatsappOptinOrigem?: string | null }, atualEm?: Date | null) {
  if (d.whatsappOptin === undefined) return {};
  if (!d.whatsappOptin) return { whatsappOptinEm: null, whatsappOptinOrigem: null };
  return { whatsappOptinEm: atualEm ?? new Date(), whatsappOptinOrigem: d.whatsappOptinOrigem ?? 'cadastro manual' };
}

/** A chave estrangeira não enxerga RLS: confirma que a conta é desta empresa. */
async function validarConta(tx: Tx, contaId?: string | null) {
  if (!contaId) return;
  const [c] = await tx.select({ id: contasBancarias.id }).from(contasBancarias).where(eq(contasBancarias.id, contaId));
  if (!c) throw new BadRequestException('Conta bancária não encontrada');
}

@Injectable()
export class PessoasService {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  listar(u: UsuarioLogado, f: FiltroPessoas) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const conds: SQL[] = [];
      if (f.papel === 'cliente') conds.push(eq(pessoas.ehCliente, true));
      if (f.papel === 'fornecedor') conds.push(eq(pessoas.ehFornecedor, true));
      if (f.papel === 'vendedor') conds.push(eq(pessoas.ehVendedor, true));
      if (f.papel === 'tecnico') conds.push(eq(pessoas.ehTecnico, true));
      if (f.situacao) conds.push(eq(pessoas.situacao, f.situacao));
      if (f.busca) {
        const termo = `%${f.busca}%`;
        const doc = somenteDigitos(f.busca);
        conds.push(
          or(ilike(pessoas.nome, termo), ilike(pessoas.nomeFantasia, termo), ilike(pessoas.email, termo), ...(doc ? [ilike(pessoas.documento, `%${doc}%`)] : []))!,
        );
      }
      const where = conds.length ? and(...conds) : undefined;
      const [{ total }] = await tx.select({ total: count() }).from(pessoas).where(where);
      const dados = await tx
        .select()
        .from(pessoas)
        .where(where)
        .orderBy(asc(pessoas.nome))
        .limit(f.porPagina)
        .offset((f.pagina - 1) * f.porPagina);
      return { dados, total, pagina: f.pagina, porPagina: f.porPagina };
    });
  }

  obter(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [p] = await tx.select().from(pessoas).where(eq(pessoas.id, id));
      if (!p) throw new NotFoundException('Cadastro não encontrado');
      return p;
    });
  }

  async criar(u: UsuarioLogado, d: CriarPessoa) {
    const { whatsappOptin, ...campos } = d;
    try {
      return await this.dbs.comEmpresa(u.empresaId, async (tx) => {
        await validarConta(tx, d.contaCobrancaId);
        const [p] = await tx
          .insert(pessoas)
          .values({ ...campos, ...dadosOptin(d), empresaId: u.empresaId })
          .returning();
        await this.auditoria.registrar(tx, u, 'CRIAR', 'pessoa', p.id, null, p);
        return p;
      });
    } catch (e) {
      if (ehDuplicado(e)) throw new ConflictException('Já existe um cadastro com este CPF/CNPJ');
      throw e;
    }
  }

  async alterar(u: UsuarioLogado, id: string, d: AlterarPessoa) {
    const { whatsappOptin, ...campos } = d;
    try {
      return await this.dbs.comEmpresa(u.empresaId, async (tx) => {
        const [antes] = await tx.select().from(pessoas).where(eq(pessoas.id, id)).for('update');
        if (!antes) throw new NotFoundException('Cadastro não encontrado');
        await validarConta(tx, d.contaCobrancaId);
        const [depois] = await tx
          .update(pessoas)
          .set({ ...campos, ...dadosOptin(d, antes.whatsappOptinEm), atualizadoEm: new Date() })
          .where(eq(pessoas.id, id))
          .returning();
        await this.auditoria.registrar(tx, u, 'ALTERAR', 'pessoa', id, antes, depois);
        return depois;
      });
    } catch (e) {
      if (ehDuplicado(e)) throw new ConflictException('Já existe um cadastro com este CPF/CNPJ');
      throw e;
    }
  }

  /** Cadastros nunca são apagados (histórico financeiro); são inativados. */
  inativar(u: UsuarioLogado, id: string) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(pessoas).where(eq(pessoas.id, id));
      if (!antes) throw new NotFoundException('Cadastro não encontrado');
      const [depois] = await tx
        .update(pessoas)
        .set({ situacao: 'INATIVO', atualizadoEm: new Date() })
        .where(eq(pessoas.id, id))
        .returning();
      await this.auditoria.registrar(tx, u, 'INATIVAR', 'pessoa', id, antes, depois);
      return depois;
    });
  }
}
