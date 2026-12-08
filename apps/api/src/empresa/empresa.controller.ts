import { Body, Controller, Get, Patch } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { camposObservacaoSchema } from '../common/observacoes';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { empresas } from '../db/schema';

/** Ordem dos campos de texto arrastada na OS/pedido (ids dos campos). */
const ordemCampos = z
  .array(z.string().regex(/^[a-z0-9-]{1,40}$/i))
  .max(60)
  .refine((l) => new Set(l).size === l.length, 'Campo repetido na ordem');

const alterarEmpresaSchema = z.object({
  razaoSocial: z.string().trim().min(2).max(200).optional(),
  nomeFantasia: z.string().trim().max(200).nullable().optional(),
  email: z.email().nullable().optional(),
  telefone: z.string().max(20).nullable().optional(),
  segmento: z.enum(['GERAL', 'INFORMATICA'], 'Escolha o tipo de empresa').optional(),
  garantiaPadraoDias: z.number().int('Garantia em dias inteiros').min(0).max(3650).nullable().optional(),
  camposObservacao: camposObservacaoSchema.optional(),
  ordemCamposOs: ordemCampos.optional(),
  ordemCamposPedido: ordemCampos.optional(),
  regimeTributario: z.enum(['MEI', 'SIMPLES', 'SIMPLES_EXCESSO', 'PRESUMIDO', 'REAL'], 'Escolha o regime tributário').nullable().optional(),
  inscricaoEstadual: z.string().trim().max(20).nullable().optional(),
  inscricaoMunicipal: z.string().trim().max(20).nullable().optional(),
});

/** Dados da própria empresa (o CNPJ não muda depois do cadastro). */
@Controller('empresa')
export class EmpresaController {
  constructor(
    private readonly dbs: DbService,
    private readonly auditoria: AuditoriaService,
  ) {}

  @Get()
  obter(@Usuario() u: UsuarioLogado) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => (await tx.select().from(empresas))[0]);
  }

  @Patch()
  @Perfis('ADMIN')
  alterar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(alterarEmpresaSchema)) d: z.infer<typeof alterarEmpresaSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const [antes] = await tx.select().from(empresas);
      const [depois] = await tx
        .update(empresas)
        .set({ ...d, atualizadoEm: new Date() })
        .where(eq(empresas.id, u.empresaId))
        .returning();
      await this.auditoria.registrar(tx, u, 'ALTERAR', 'empresa', u.empresaId, antes, depois);
      return depois;
    });
  }
}
