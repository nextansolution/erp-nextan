import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { UsuarioLogado } from '../common/auth';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { empresas, usuarios } from '../db/schema';
import { IDS_MODULOS, ModuloId, MODULOS } from './catalogo';

/** Quanto tempo a lista de módulos desligados fica guardada em memória (evita ler o banco em toda requisição). */
const VALIDADE_MS = 30_000;

@Injectable()
export class ModulosService {
  private cache = new Map<string, { desligados: string[]; ate: number }>();

  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Módulos desligados da empresa. */
  async desligados(empresaId: string): Promise<string[]> {
    const c = this.cache.get(empresaId);
    if (c && c.ate > Date.now()) return c.desligados;
    const [e] = await this.dbs.comEmpresa(empresaId, (tx) => tx.select({ d: empresas.modulosDesligados }).from(empresas).where(eq(empresas.id, empresaId)));
    const desligados = e?.d ?? [];
    this.cache.set(empresaId, { desligados, ate: Date.now() + VALIDADE_MS });
    return desligados;
  }

  private lista(desligados: string[]) {
    return MODULOS.map((m) => ({ ...m, emBreve: 'emBreve' in m ? m.emBreve : false, ligado: !desligados.includes(m.id) }));
  }

  /** É ADMIN da empresa dona do ERP (NEXTAN)? Só ela liga e desliga módulos das empresas. */
  async ehPlataforma(u: UsuarioLogado) {
    if (u.perfil !== 'ADMIN' || !config.plataformaCnpjs.length) return false;
    const [e] = await this.dbs.comEmpresa(u.empresaId, (tx) => tx.select({ cnpj: empresas.cnpj }).from(empresas).where(eq(empresas.id, u.empresaId)));
    return !!e && config.plataformaCnpjs.includes(e.cnpj);
  }

  /** Módulos da empresa logada (o menu esconde os desligados). */
  async daEmpresa(u: UsuarioLogado) {
    return { plataforma: await this.ehPlataforma(u), modulos: this.lista(await this.desligados(u.empresaId)) };
  }

  /** Todas as empresas do ERP com os módulos de cada uma (só NEXTAN). */
  async empresasPlataforma(u: UsuarioLogado) {
    if (!(await this.ehPlataforma(u))) throw new ForbiddenException('Só a NEXTAN pode ver os módulos das empresas');
    // usuarios não tem RLS: dá a lista de empresas; os dados de cada uma são lidos "presos" a ela.
    const ids = await this.dbs.db.selectDistinct({ empresaId: usuarios.empresaId }).from(usuarios);
    const lista = [];
    for (const { empresaId } of ids) {
      const [e] = await this.dbs.comEmpresa(empresaId, (tx) =>
        tx.select({ id: empresas.id, razaoSocial: empresas.razaoSocial, nomeFantasia: empresas.nomeFantasia, cnpj: empresas.cnpj, d: empresas.modulosDesligados }).from(empresas),
      );
      if (e) lista.push({ id: e.id, razaoSocial: e.razaoSocial, nomeFantasia: e.nomeFantasia, cnpj: e.cnpj, modulos: this.lista(e.d) });
    }
    return lista.sort((a, b) => a.razaoSocial.localeCompare(b.razaoSocial));
  }

  /** Liga ou desliga um módulo de uma empresa (só NEXTAN). Nada é apagado: os dados do módulo voltam quando ele é religado. */
  async alterar(u: UsuarioLogado, empresaId: string, modulo: ModuloId, ligado: boolean) {
    if (!(await this.ehPlataforma(u))) throw new ForbiddenException('Só a NEXTAN pode ligar ou desligar módulos das empresas');
    if (!IDS_MODULOS.includes(modulo)) throw new NotFoundException('Módulo não encontrado');
    const r = await this.dbs.comEmpresa(empresaId, async (tx) => {
      const [antes] = await tx.select({ modulosDesligados: empresas.modulosDesligados }).from(empresas).where(eq(empresas.id, empresaId)).for('update');
      if (!antes) throw new NotFoundException('Empresa não encontrada');
      const sem = antes.modulosDesligados.filter((m) => m !== modulo);
      const depois = ligado ? sem : [...sem, modulo];
      await tx.update(empresas).set({ modulosDesligados: depois, atualizadoEm: new Date() }).where(eq(empresas.id, empresaId));
      await this.auditoria.registrar(tx, { id: null, empresaId }, 'ALTERAR', 'modulos', empresaId, antes, { modulosDesligados: depois, alteradoPor: `NEXTAN: ${u.nome}` });
      return depois;
    });
    this.cache.delete(empresaId);
    return this.lista(r);
  }
}
