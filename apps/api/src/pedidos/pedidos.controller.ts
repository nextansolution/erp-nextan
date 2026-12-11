import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Perfis, Usuario, UsuarioLogado } from '../common/auth';
import { ZodPipe } from '../common/zod.pipe';
import { Faturar, faturarSchema } from '../os/os.schemas';
import { AlterarPedido, alterarPedidoSchema, CriarPedido, criarPedidoSchema, FiltroPedidos, filtroPedidosSchema, mudarStatusPedidoSchema } from './pedidos.schemas';
import { PedidosService } from './pedidos.service';
import { DadosEstorno, EstornoService, estornoSchema } from '../financeiro/estorno';
import { Modulo } from '../modulos/modulo.guard';

@Modulo('pedidos')
@Controller('pedidos')
export class PedidosController {
  constructor(
    private readonly service: PedidosService,
    private readonly estorno: EstornoService,
  ) {}

  @Get()
  listar(@Usuario() u: UsuarioLogado, @Query(new ZodPipe(filtroPedidosSchema)) f: FiltroPedidos) {
    return this.service.listar(u, f);
  }

  @Get('vendedores')
  vendedores(@Usuario() u: UsuarioLogado) {
    return this.service.vendedores(u);
  }

  @Get(':id')
  obter(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.obter(u, id);
  }

  @Post()
  @Perfis('OPERACIONAL', 'FINANCEIRO')
  criar(@Usuario() u: UsuarioLogado, @Body(new ZodPipe(criarPedidoSchema)) d: CriarPedido) {
    return this.service.criar(u, d);
  }

  @Patch(':id')
  @Perfis('OPERACIONAL', 'FINANCEIRO')
  alterar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(alterarPedidoSchema)) d: AlterarPedido) {
    return this.service.alterar(u, id, d);
  }

  @Post(':id/status')
  @HttpCode(200)
  @Perfis('OPERACIONAL', 'FINANCEIRO')
  status(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(mudarStatusPedidoSchema)) d: { status: any }) {
    return this.service.mudarStatus(u, id, d.status);
  }

  /** Gera as contas a receber do pedido (só o financeiro). */
  @Post(':id/faturar')
  @Perfis('FINANCEIRO')
  faturar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(faturarSchema)) d: Faturar) {
    return this.service.faturar(u, id, d);
  }

  /** O que o estorno vai desfazer (contas, recebimentos, NFS-e), para confirmar na tela. */
  @Get(':id/estorno')
  previaEstorno(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string) {
    return this.estorno.previa(u, { tipo: 'PEDIDO', id });
  }

  /** Desfaz o faturamento: contas a receber, boletos, NFS-e, e o pedido volta para aprovado (só o financeiro). */
  @Post(':id/estornar')
  @HttpCode(200)
  @Perfis('FINANCEIRO')
  async estornar(@Usuario() u: UsuarioLogado, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(estornoSchema)) d: DadosEstorno) {
    const estorno = await this.estorno.estornar(u, { tipo: 'PEDIDO', id }, d);
    return { ...(await this.service.obter(u, id)), estorno };
  }
}
