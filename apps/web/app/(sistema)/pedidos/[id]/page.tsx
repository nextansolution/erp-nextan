'use client';

import { BarraSalvar } from '@/components/BarraSalvar';
import { Estornar, textoEstorno } from '@/components/Estornar';
import { useParams, useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { EscolherCliente } from '@/components/EscolherCliente';
import { EditorDatas, EscolherPagamento } from '@/components/EscolherPagamento';
import { datasDoMeio, MeioPagamento } from '@/lib/pagamento';
import { CampoTexto, ordenarCampos, SELO_EQUIPE } from '@/components/CampoTexto';
import { ListaArrastavel } from '@/components/ListaArrastavel';
import { EditorItens, ItemLinha, LINHA_VAZIA, num, totalItens } from '@/components/EditorItens';
import { Aviso, Botao, Cabecalho, Campo, Selecao, Selo } from '@/components/ui';
import { urlComDestaque } from '@/lib/destaque';
import { api, ErroApi, formatarMoeda, lerSessao } from '@/lib/api';
import { CampoObservacao, STATUS_PEDIDO } from '@/lib/os';

const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const daquiA = (dias: number) => {
  const d = new Date(hoje() + 'T12:00');
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
};
const dataBr = (d?: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00' : d).toLocaleDateString('pt-BR') : '');
const moedaBr = (v: string | number) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 });

export default function FormPedido() {
  const { id } = useParams<{ id: string }>();
  const novo = id === 'novo';
  const router = useRouter();
  const perfil = lerSessao()?.usuario.perfil ?? 'LEITURA';
  const pode = perfil !== 'LEITURA';
  const financeiro = perfil === 'ADMIN' || perfil === 'FINANCEIRO';

  const [f, setF] = useState<any>({
    clienteId: '',
    vendedorId: '',
    validade: daquiA(15),
    previsaoEntrega: '',
    condicaoPagamento: '',
    meioPagamentoId: '',
    vencimentos: null as string[] | null,
    desconto: '0,00',
    frete: '0,00',
    observacoes: '',
    observacoesExtras: {},
  });
  const [itens, setItens] = useState<ItemLinha[]>([{ ...LINHA_VAZIA }]);
  const [pedido, setPedido] = useState<any>(null);
  const [clientes, setClientes] = useState<any[]>([]);
  const [vendedores, setVendedores] = useState<any[]>([]);
  const [contas, setContas] = useState<any[]>([]);
  const [camposObs, setCamposObs] = useState<CampoObservacao[]>([]);
  const [ordemCampos, setOrdemCampos] = useState<string[]>([]);
  const [fat, setFat] = useState<any>(null);
  const [meios, setMeios] = useState<MeioPagamento[]>([]);
  /** Datas que o faturamento sugere: as do meio (contando de hoje), as do calendário ou hoje. */
  const datasSugeridas = (o: any, lista = meios): string[] => {
    const m = lista.find((x) => x.id === o.meioPagamentoId);
    return m ? datasDoMeio(m.dias) : o.vencimentos?.length ? o.vencimentos : [hoje()];
  };
  const [confirmarCancelar, setConfirmarCancelar] = useState(false);
  const [estornando, setEstornando] = useState(false);
  const [aviso, setAviso] = useState<{
    tipo: 'erro' | 'ok';
    texto: string;
  } | null>(null);
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);

  const aplicar = (p: any) => {
    setPedido(p);
    setF({
      clienteId: p.clienteId,
      vendedorId: p.vendedorId ?? '',
      validade: p.validade ?? '',
      previsaoEntrega: p.previsaoEntrega ?? '',
      condicaoPagamento: p.condicaoPagamento ?? '',
      meioPagamentoId: p.meioPagamentoId ?? '',
      vencimentos: p.vencimentos ?? null,
      desconto: moedaBr(p.desconto),
      frete: moedaBr(p.frete),
      observacoes: p.observacoes ?? '',
      observacoesExtras: p.observacoesExtras ?? {},
    });
    setItens(
      p.itens.map((i: any) => ({
        itemId: i.itemId,
        descricao: i.descricao,
        quantidade: Number(i.quantidade).toLocaleString('pt-BR'),
        valorUnitario: moedaBr(i.valorUnitario),
      })),
    );
  };

  useEffect(() => {
    api('/pedidos/vendedores').then(setVendedores);
    api('/contas-bancarias').then((r) => setContas(r.filter((c: any) => c.ativo)));
    api('/meios-pagamento').then(setMeios);
    api('/empresa').then((e) => {
      setCamposObs((e.camposObservacao ?? []).filter((c: CampoObservacao) => c.emPedido));
      setOrdemCampos(e.ordemCamposPedido ?? []);
    });
    if (!novo) api(`/pedidos/${id}`).then(aplicar);
    else setF((x: any) => ({ ...x, vendedorId: lerSessao()?.usuario.id ?? '' }));
  }, [id, novo]);

  const travado = !pode || (!!pedido && ['FATURADO', 'CANCELADO'].includes(pedido.status));
  const subtotal = totalItens(itens);
  const total = subtotal - num(f.desconto) + num(f.frete);
  const set = (k: string, v: any) => setF({ ...f, [k]: v });
  // Observações do pedido (as criadas pela empresa + a geral), na ordem que a empresa arrastou.
  const camposTexto = ordenarCampos(
    [
      ...camposObs.map((c) => ({
        id: c.id,
        rotulo: c.rotulo,
        soEquipe: !c.imprimir,
        valor: f.observacoesExtras[c.id] ?? '',
        aoMudar: (v: string) => set('observacoesExtras', { ...f.observacoesExtras, [c.id]: v }),
      })),
      {
        id: 'observacoes',
        rotulo: 'Observações (saem na impressão)',
        soEquipe: false,
        valor: f.observacoes,
        aoMudar: (v: string) => set('observacoes', v),
      },
    ],
    ordemCampos,
  );
  async function salvarOrdem(novos: { id: string }[]) {
    const ordemCamposPedido = novos.map((c) => c.id);
    setOrdemCampos(ordemCamposPedido);
    try {
      await api('/empresa', { metodo: 'PATCH', corpo: { ordemCamposPedido } });
    } catch (e: any) {
      setAviso({
        tipo: 'erro',
        texto: `Não deu para salvar a ordem: ${e.message}`,
      });
    }
  }

  async function salvar(e?: FormEvent) {
    e?.preventDefault();
    setAviso(null);
    setCampos({});
    setOcupado(true);
    try {
      const corpo: any = {
        vendedorId: f.vendedorId || null,
        validade: f.validade || null,
        previsaoEntrega: f.previsaoEntrega || null,
        condicaoPagamento: f.condicaoPagamento,
        meioPagamentoId: f.meioPagamentoId || null,
        vencimentos: f.meioPagamentoId ? null : f.vencimentos,
        desconto: f.desconto || '0',
        frete: f.frete || '0',
        observacoes: f.observacoes,
        observacoesExtras: f.observacoesExtras,
        itens: itens.filter((i) => i.descricao.trim()),
      };
      if (novo) {
        const p = await api('/pedidos', {
          metodo: 'POST',
          corpo: { ...corpo, clienteId: f.clienteId },
        });
        router.push(urlComDestaque('/pedidos', p));
      } else {
        const p = await api(`/pedidos/${id}`, { metodo: 'PATCH', corpo });
        router.push(urlComDestaque('/pedidos', p));
      }
    } catch (e: any) {
      if (e instanceof ErroApi) setCampos(e.campos);
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  async function mudarStatus(status: string) {
    setAviso(null);
    setOcupado(true);
    try {
      aplicar(
        await api(`/pedidos/${id}/status`, {
          metodo: 'POST',
          corpo: { status },
        }),
      );
      setConfirmarCancelar(false);
      setAviso({
        tipo: 'ok',
        texto: status === 'APROVADO' ? 'Pedido aprovado.' : status === 'CANCELADO' ? 'Pedido cancelado.' : 'Voltou para orçamento.',
      });
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  async function faturar() {
    setAviso(null);
    setOcupado(true);
    try {
      const r = await api(`/pedidos/${id}/faturar`, {
        metodo: 'POST',
        corpo: { ...fat, contaBancariaId: fat.contaBancariaId || null },
      });
      aplicar(r);
      setFat(null);
      const erros = r.cobrancas.filter((c: any) => c.status !== 'EMITIDA').length;
      setAviso({
        tipo: erros ? 'erro' : 'ok',
        texto: `Pedido faturado em ${r.faturamento.length}x.${r.cobrancas.length ? (erros ? ` ${erros} boleto(s) com erro: veja em Cobranças.` : ' Boleto(s) emitido(s).') : ''}`,
      });
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  const cliente = pedido?.cliente ?? clientes.find((c) => c.id === f.clienteId);
  return (
    <form onSubmit={salvar} className="space-y-4 md:space-y-6">
      <Cabecalho titulo={novo ? 'Novo orçamento' : `Pedido ${pedido?.numero ?? ''}`}>
        <Botao type="button" variante="secundario" onClick={() => router.push('/pedidos')}>
          Voltar
        </Botao>
        {!novo && (
          <Botao type="button" variante="secundario" onClick={() => window.open(`/imprimir/pedido/${id}`, '_blank')}>
            Imprimir
          </Botao>
        )}
      </Cabecalho>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      {estornando && (
        <Estornar
          caminho={`/pedidos/${id}`}
          aoFechar={() => setEstornando(false)}
          aoEstornar={async (r) => {
            setEstornando(false);
            aplicar(await api(`/pedidos/${id}`));
            setAviso({ tipo: 'ok', texto: textoEstorno(r) });
          }}
        />
      )}

      {pedido && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:flex md:flex-wrap md:items-center md:gap-3 md:space-y-0">
          <div className="flex items-center gap-3">
            <Selo texto={STATUS_PEDIDO[pedido.status].rotulo} cor={STATUS_PEDIDO[pedido.status].cor} />
            <span className="text-sm text-slate-500">
              Criado em {dataBr(pedido.criadoEm)}
              {pedido.aprovadoEm && ` · aprovado em ${dataBr(pedido.aprovadoEm)}`}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 md:ml-auto md:flex md:flex-wrap">
            {pode && !confirmarCancelar && pedido.status === 'ORCAMENTO' && (
              <Botao type="button" disabled={ocupado} onClick={() => mudarStatus('APROVADO')}>
                Cliente aprovou
              </Botao>
            )}
            {pode && !confirmarCancelar && pedido.status === 'APROVADO' && (
              <Botao type="button" variante="secundario" disabled={ocupado} onClick={() => mudarStatus('ORCAMENTO')}>
                Voltar a orçamento
              </Botao>
            )}
            {financeiro && pedido.status === 'APROVADO' && !fat && !confirmarCancelar && (
              <Botao
                type="button"
                onClick={() =>
                  setFat({
                    vencimentos: datasSugeridas(pedido),
                    contaBancariaId: '',
                    emitirCobranca: true,
                  })
                }
              >
                Faturar {formatarMoeda(pedido.total)}
              </Botao>
            )}
            {financeiro && pedido.status === 'FATURADO' && pedido.faturamento?.some((l: any) => l.status !== 'CANCELADO') && (
              <Botao type="button" variante="perigo" disabled={ocupado} onClick={() => setEstornando(true)} title="Desfaz o financeiro, os boletos e a NFS-e; o pedido volta para aprovado">
                Estornar
              </Botao>
            )}
            {pode && !confirmarCancelar && ['ORCAMENTO', 'APROVADO'].includes(pedido.status) && (
              <Botao type="button" variante="perigo" onClick={() => setConfirmarCancelar(true)}>
                Cancelar
              </Botao>
            )}
          </div>
          {confirmarCancelar && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-full text-sm text-slate-700 md:w-auto">Cancelar este pedido? Não dá para desfazer.</span>
              <Botao type="button" variante="perigo" disabled={ocupado} onClick={() => mudarStatus('CANCELADO')}>
                Sim, cancelar
              </Botao>
              <Botao type="button" variante="secundario" onClick={() => setConfirmarCancelar(false)}>
                Voltar
              </Botao>
            </div>
          )}
        </section>
      )}

      {fat && (
        <section className="space-y-4 rounded-xl border border-marca/30 bg-marca-clara p-4 md:p-6">
          <h2 className="font-medium">
            Faturar pedido {pedido.numero}: {formatarMoeda(pedido.total)}
          </h2>
          <EditorDatas datas={fat.vencimentos} total={Number(pedido.total)} aoMudar={(d) => setFat({ ...fat, vencimentos: d })} />
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <Selecao rotulo="Banco de cobrança" className="col-span-2 md:col-span-1" value={fat.contaBancariaId} onChange={(e) => setFat({ ...fat, contaBancariaId: e.target.value })}>
              <option value="">Padrão (do cliente ou da empresa)</option>
              {contas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </Selecao>
            <label className="col-span-2 flex items-center gap-2 text-sm md:col-span-1 md:items-end md:pb-2">
              <input type="checkbox" className="h-5 w-5 accent-marca" checked={fat.emitirCobranca} onChange={(e) => setFat({ ...fat, emitirCobranca: e.target.checked })} />
              Emitir boleto/Pix agora
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2 md:flex">
            <Botao type="button" disabled={ocupado} onClick={faturar}>
              {ocupado ? 'Faturando…' : 'Confirmar'}
            </Botao>
            <Botao type="button" variante="secundario" onClick={() => setFat(null)}>
              Voltar
            </Botao>
          </div>
        </section>
      )}

      <section className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:grid-cols-4 md:p-6">
        {novo ? (
          <EscolherCliente
            className="col-span-2"
            valor={f.clienteId}
            aoEscolher={(p) => {
              set('clienteId', p?.id ?? '');
              if (p) setClientes([p]);
            }}
          />
        ) : (
          <div className="col-span-2 text-sm">
            <span className="mb-1 block font-medium text-slate-700">Cliente</span>
            {cliente?.nomeFantasia || cliente?.nome}
            {cliente?.telefone && (
              <a href={`tel:${cliente.telefone}`} className="ml-2 text-marca underline">
                ligar
              </a>
            )}
          </div>
        )}
        <Selecao rotulo="Vendedor" className="col-span-2" disabled={travado} value={f.vendedorId} onChange={(e) => set('vendedorId', e.target.value)}>
          <option value="">Ninguém</option>
          {vendedores.map((v) => (
            <option key={v.id} value={v.id}>
              {v.nome}
            </option>
          ))}
        </Selecao>
        <Campo rotulo="Válido até" type="date" disabled={travado} value={f.validade} onChange={(e) => set('validade', e.target.value)} />
        <Campo rotulo="Previsão de entrega" type="date" disabled={travado} value={f.previsaoEntrega} onChange={(e) => set('previsaoEntrega', e.target.value)} />
        <div className="col-span-2">
          <EscolherPagamento
            referencia={pedido ? `PED${pedido.numero}` : undefined}
            meios={meios}
            meioId={f.meioPagamentoId}
            vencimentos={f.vencimentos}
            texto={f.condicaoPagamento}
            total={total}
            travado={travado}
            admin={perfil === 'ADMIN'}
            aoMudar={(v) => setF({ ...f, ...v })}
          />
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
        <h2 className="mb-3 font-medium">Produtos e serviços</h2>
        <EditorItens itens={itens} onChange={setItens} travado={travado} />
        {campos.itens && <p className="mt-2 text-sm text-red-600">{campos.itens}</p>}
        <div className="mt-4 grid grid-cols-2 items-end gap-3 text-sm md:flex md:flex-wrap md:justify-end md:gap-6">
          <span className="col-span-2 md:col-span-1 md:self-center">Subtotal: {formatarMoeda(subtotal)}</span>
          <Campo className="md:w-32" rotulo="Desconto" inputMode="decimal" disabled={travado} value={f.desconto} onChange={(e) => set('desconto', e.target.value)} erro={campos.desconto} />
          <Campo className="md:w-32" rotulo="Frete" inputMode="decimal" disabled={travado} value={f.frete} onChange={(e) => set('frete', e.target.value)} erro={campos.frete} />
          <span className="col-span-2 text-right text-base font-semibold md:self-center">Total: {formatarMoeda(total)}</span>
        </div>
      </section>

      {!novo && pedido?.faturamento?.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
          <h2 className="mb-3 font-medium">Faturamento</h2>
          <ul className="divide-y text-sm">
            {pedido.faturamento.map((l: any) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  {l.descricao} · vence {dataBr(l.vencimento)}
                </span>
                <span className="flex items-center gap-2">
                  {formatarMoeda(l.valor)}
                  <Selo texto={l.status} cor={l.status === 'PAGO' ? 'verde' : l.status === 'CANCELADO' ? 'cinza' : 'azul'} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ListaArrastavel className="space-y-4 md:space-y-6" itens={camposTexto} chave={(c) => c.id} habilitado={perfil === 'ADMIN'} aoMudar={salvarOrdem}>
        {(c, alca) => (
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
            <CampoTexto rotulo={c.rotulo} linhas={2} disabled={travado} selo={c.soEquipe ? SELO_EQUIPE : undefined} alca={alca} valor={c.valor} aoMudar={c.aoMudar} erro={campos[c.id]} />
          </section>
        )}
      </ListaArrastavel>

      {/* Total e salvar sempre à mão, presos no rodapé enquanto rola a tela. */}
      {!travado && (
        <BarraSalvar
          resumo={
            <>
              Total <strong className="text-base">{formatarMoeda(total)}</strong>
            </>
          }
        >
          <Botao type="button" variante="secundario" onClick={() => router.push('/pedidos')}>
            Voltar
          </Botao>
          <Botao disabled={ocupado}>{ocupado ? 'Salvando…' : novo ? 'Criar orçamento' : 'Salvar'}</Botao>
        </BarraSalvar>
      )}
    </form>
  );
}
