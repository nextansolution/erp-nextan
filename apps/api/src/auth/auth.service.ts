import { ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { empresas, usuarios } from '../db/schema';
import type { CadastroEmpresa, Login } from './auth.schemas';

const HASH_FALSO = bcrypt.hashSync('senha-que-nao-existe', 10);

@Injectable()
export class AuthService {
  constructor(
    private readonly dbs: DbService,
    private readonly jwt: JwtService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Cria uma empresa nova com o primeiro usuário ADMIN (onboarding / SaaS). */
  async cadastrarEmpresa(d: CadastroEmpresa) {
    if (!config.permitirCadastro) throw new ForbiddenException('Cadastro de novas empresas desativado');

    const existe = await this.dbs.db
      .select({ id: usuarios.id })
      .from(usuarios)
      .where(sql`lower(${usuarios.email}) = lower(${d.admin.email})`);
    if (existe.length) throw new ConflictException('Já existe um usuário com este e-mail');

    const empresaId = randomUUID();
    const senhaHash = await bcrypt.hash(d.admin.senha, 10);
    try {
      return await this.dbs.comEmpresa(empresaId, async (tx) => {
        const [empresa] = await tx
          .insert(empresas)
          .values({ id: empresaId, razaoSocial: d.empresa.razaoSocial, nomeFantasia: d.empresa.nomeFantasia, cnpj: d.empresa.cnpj, iaFranquiaMensal: config.iaFranquiaPadrao })
          .returning();
        const [admin] = await tx
          .insert(usuarios)
          .values({ empresaId, nome: d.admin.nome, email: d.admin.email.toLowerCase(), senhaHash, perfil: 'ADMIN' })
          .returning();
        await this.auditoria.registrar(tx, { id: admin.id, empresaId }, 'CRIAR', 'empresa', empresaId, null, empresa);
        return this.emitirToken(admin, empresa.razaoSocial);
      });
    } catch (e: any) {
      if (e?.cause?.code === '23505' || e?.code === '23505') throw new ConflictException('CNPJ já cadastrado');
      throw e;
    }
  }

  async login(d: Login) {
    const [u] = await this.dbs.db
      .select()
      .from(usuarios)
      .where(sql`lower(${usuarios.email}) = lower(${d.email})`);
    // Compara mesmo sem usuário, para não revelar quais e-mails existem pelo tempo de resposta.
    const ok = await bcrypt.compare(d.senha, u?.senhaHash ?? HASH_FALSO);
    if (!u || !ok || !u.ativo) throw new UnauthorizedException('E-mail ou senha incorretos');

    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [empresa] = await tx.select().from(empresas).where(eq(empresas.id, u.empresaId));
      if (!empresa?.ativo) throw new UnauthorizedException('Empresa inativa');
      await tx.update(usuarios).set({ ultimoLoginEm: new Date() }).where(eq(usuarios.id, u.id));
      await this.auditoria.registrar(tx, { id: u.id, empresaId: u.empresaId }, 'LOGIN', 'usuario', u.id);
      return this.emitirToken(u, empresa.razaoSocial);
    });
  }

  private async emitirToken(u: typeof usuarios.$inferSelect, empresaNome: string) {
    const token = await this.jwt.signAsync({ sub: u.id, empresaId: u.empresaId, perfil: u.perfil, nome: u.nome });
    return {
      token,
      usuario: { id: u.id, nome: u.nome, email: u.email, perfil: u.perfil },
      empresa: { id: u.empresaId, nome: empresaNome },
    };
  }
}
