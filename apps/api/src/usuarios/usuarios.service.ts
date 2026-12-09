import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { senhaSchema } from '../auth/auth.schemas';
import { AuditoriaService } from '../auditoria/auditoria.service';
import type { UsuarioLogado } from '../common/auth';
import { chaveCelular, numeroInternacional } from '../common/celular';
import { DbService } from '../db/db.service';
import { usuarios } from '../db/schema';

const perfil = z.enum(['ADMIN', 'FINANCEIRO', 'OPERACIONAL', 'LEITURA']);
/** Celular com DDD de onde o usuário manda mensagens ao ERP pelo WhatsApp. Vazio = não usa. */
const whatsapp = z
  .string()
  .trim()
  .max(25)
  .nullable()
  .optional()
  .transform((v) => (v ? numeroInternacional(v) : v === undefined ? undefined : null))
  .refine((v) => !v || (v.startsWith('55') && (v.length === 12 || v.length === 13)), 'Celular inválido: use DDD + número');
export const criarUsuarioSchema = z.object({
  nome: z.string().trim().min(2).max(150),
  email: z.email('E-mail inválido').transform((v) => v.toLowerCase()),
  senha: senhaSchema,
  perfil,
  whatsapp,
});
export const alterarUsuarioSchema = z.object({
  nome: z.string().trim().min(2).max(150).optional(),
  perfil: perfil.optional(),
  ativo: z.boolean().optional(),
  senha: senhaSchema.optional(),
  whatsapp,
});
export type CriarUsuario = z.infer<typeof criarUsuarioSchema>;
export type AlterarUsuario = z.infer<typeof alterarUsuarioSchema>;

/** Campos que podem sair da API (nunca o hash da senha). */
const publico = {
  id: usuarios.id,
  nome: usuarios.nome,
  email: usuarios.email,
  perfil: usuarios.perfil,
  whatsapp: usuarios.whatsapp,
  ativo: usuarios.ativo,
  ultimoLoginEm: usuarios.ultimoLoginEm,
  criadoEm: usuarios.criadoEm,
};

/**
 * A tabela `usuarios` não tem RLS (o login precisa buscá-la por e-mail),
 * então TODA consulta aqui filtra por empresa_id explicitamente.
 */
@Injectable()
export class UsuariosService {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  listar(u: UsuarioLogado) {
    return this.dbs.db.select(publico).from(usuarios).where(eq(usuarios.empresaId, u.empresaId)).orderBy(asc(usuarios.nome));
  }

  async criar(u: UsuarioLogado, d: CriarUsuario) {
    const [existe] = await this.dbs.db.select({ id: usuarios.id }).from(usuarios).where(sql`lower(${usuarios.email}) = ${d.email}`);
    if (existe) throw new ConflictException('Já existe um usuário com este e-mail');
    await this.celularLivre(u.empresaId, d.whatsapp);
    const senhaHash = await bcrypt.hash(d.senha, 10);
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [novo] = await tx
        .insert(usuarios)
        .values({ empresaId: u.empresaId, nome: d.nome, email: d.email, perfil: d.perfil, whatsapp: d.whatsapp ?? null, senhaHash })
        .returning(publico);
      await this.auditoria.registrar(tx, u, 'CRIAR', 'usuario', novo.id, null, novo);
      return novo;
    });
  }

  /** O mesmo celular não pode falar por dois usuários (o ERP não saberia quem é). */
  private async celularLivre(empresaId: string, numero: string | null | undefined, exceto?: string) {
    if (!numero) return;
    const chave = chaveCelular(numero);
    const outros = await this.dbs.db
      .select({ id: usuarios.id, nome: usuarios.nome, whatsapp: usuarios.whatsapp })
      .from(usuarios)
      .where(and(eq(usuarios.empresaId, empresaId), eq(usuarios.ativo, true), sql`${usuarios.whatsapp} is not null`));
    const dono = outros.find((o) => o.id !== exceto && chaveCelular(o.whatsapp) === chave);
    if (dono) throw new ConflictException(`Este celular já está no cadastro de ${dono.nome}`);
  }

  async alterar(u: UsuarioLogado, id: string, d: AlterarUsuario) {
    await this.celularLivre(u.empresaId, d.whatsapp, id);
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const daEmpresa = and(eq(usuarios.id, id), eq(usuarios.empresaId, u.empresaId));
      const [antes] = await tx.select(publico).from(usuarios).where(daEmpresa).for('update');
      if (!antes) throw new NotFoundException('Usuário não encontrado');

      const deixaDeSerAdmin = antes.perfil === 'ADMIN' && ((d.perfil && d.perfil !== 'ADMIN') || d.ativo === false);
      if (deixaDeSerAdmin) {
        const [{ outros }] = await tx
          .select({ outros: sql<number>`count(*)::int` })
          .from(usuarios)
          .where(and(eq(usuarios.empresaId, u.empresaId), eq(usuarios.perfil, 'ADMIN'), eq(usuarios.ativo, true), ne(usuarios.id, id)));
        if (outros === 0) throw new BadRequestException('A empresa precisa de pelo menos um administrador ativo');
      }

      const { senha, ...campos } = d;
      const [depois] = await tx
        .update(usuarios)
        .set({ ...campos, ...(senha ? { senhaHash: await bcrypt.hash(senha, 10) } : {}), atualizadoEm: new Date() })
        .where(daEmpresa)
        .returning(publico);
      await this.auditoria.registrar(tx, u, d.ativo === false ? 'INATIVAR' : 'ALTERAR', 'usuario', id, antes, {
        ...depois,
        ...(senha ? { senhaAlterada: true } : {}),
      });
      return depois;
    });
  }
}
