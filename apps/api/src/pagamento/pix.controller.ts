import { BadRequestException, Body, Controller, HttpCode, Post } from '@nestjs/common';
import { z } from 'zod';
import { Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { decimal } from '../contratos/contratos.schemas';
import { DbService, Tx } from '../db/db.service';
import { and, desc, eq, isNotNull } from 'drizzle-orm';
import { contasBancarias, empresas } from '../db/schema';
import { codigoPix } from './pix';

const pedidoPixSchema = z.object({
  valor: decimal(2).refine((v) => Number(v) > 0, 'Valor precisa ser maior que zero'),
  /** Identificação que aparece no extrato (ex.: OS123). */
  txid: z.string().trim().max(25).optional(),
  descricao: z.string().trim().max(40).optional(),
  /** Conta escolhida; sem ela, a conta padrão (ou a primeira ativa com chave Pix). */
  contaBancariaId: z.uuid().optional(),
});

/**
 * Pix copia e cola com a chave da conta escolhida (ou a padrão, ou a primeira ativa com chave Pix).
 * Devolve null quando a empresa não tem chave Pix cadastrada.
 */
export async function pixDaEmpresa(tx: Tx, d: { valor: string | number; txid?: string; descricao?: string; contaBancariaId?: string }) {
  const [e] = await tx.select().from(empresas);
  const [c] = await tx
    .select()
    .from(contasBancarias)
    .where(and(eq(contasBancarias.ativo, true), isNotNull(contasBancarias.chavePix), ...(d.contaBancariaId ? [eq(contasBancarias.id, d.contaBancariaId)] : [])))
    .orderBy(desc(contasBancarias.padrao), contasBancarias.nome)
    .limit(1);
  if (!c?.chavePix) return null;
  const codigo = codigoPix({ chave: c.chavePix, nome: c.pixNome || e.nomeFantasia || e.razaoSocial, cidade: c.pixCidade || 'BRASIL', valor: Number(d.valor), txid: d.txid, descricao: d.descricao });
  return { codigo, valor: Number(d.valor).toFixed(2), chave: c.chavePix, conta: c.nome };
}

/** Gera o Pix copia e cola (e o QR code na tela) com a chave da empresa. Só consulta: não cobra nada. */
@Controller('pix')
export class PixController {
  constructor(private readonly dbs: DbService) {}

  @Post('codigo')
  @HttpCode(200)
  gerar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(pedidoPixSchema)) d: z.infer<typeof pedidoPixSchema>) {
    return this.dbs.comEmpresa(u.empresaId, async (tx) => {
      const r = await pixDaEmpresa(tx, d);
      if (!r) throw new BadRequestException('Cadastre a chave Pix em Configurações > Contas bancárias e Pix');
      return r;
    });
  }
}
