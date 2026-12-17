import { Injectable } from '@nestjs/common';
import { desc, eq, and } from 'drizzle-orm';
import type { UsuarioLogado } from '../common/auth';
import { DbService, Tx } from '../db/db.service';
import { auditoria } from '../db/schema';

const OCULTOS = new Set(['senhaHash']);
const limpar = (o: unknown) =>
  o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([k]) => !OCULTOS.has(k))) : (o ?? null);

@Injectable()
export class AuditoriaService {
  constructor(private readonly dbs: DbService) {}

  /** Grava quem fez o quê, dentro da mesma transação da alteração. */
  async registrar(
    tx: Tx,
    usuario: { id: string | null; empresaId: string },
    acao: 'CRIAR' | 'ALTERAR' | 'INATIVAR' | 'LOGIN' | 'BAIXA' | 'EMITIR' | 'CANCELAR' | 'SUSPENDER' | 'REATIVAR' | 'REAJUSTAR' | 'ENVIAR' | 'RECEBER' | 'REMOVER' | 'ESTORNAR' | 'EXCLUIR' | 'AGRUPAR' | 'DESAGRUPAR' | 'SIMULAR_PAGAMENTO' | 'CADASTRAR_AVISOS' | 'IMPORTAR' | 'DESFAZER_IMPORTACAO',
    entidade: string,
    entidadeId: string | null,
    antes?: unknown,
    depois?: unknown,
  ) {
    await tx.insert(auditoria).values({
      empresaId: usuario.empresaId,
      usuarioId: usuario.id,
      acao,
      entidade,
      entidadeId,
      antes: limpar(antes),
      depois: limpar(depois),
    });
  }

  listar(usuario: UsuarioLogado, filtro: { entidade?: string; entidadeId?: string; limite: number }) {
    return this.dbs.comEmpresa(usuario.empresaId, (tx) => {
      const conds = [];
      if (filtro.entidade) conds.push(eq(auditoria.entidade, filtro.entidade));
      if (filtro.entidadeId) conds.push(eq(auditoria.entidadeId, filtro.entidadeId));
      return tx
        .select()
        .from(auditoria)
        .where(conds.length ? and(...conds) : undefined)
        .orderBy(desc(auditoria.id))
        .limit(filtro.limite);
    });
  }
}
