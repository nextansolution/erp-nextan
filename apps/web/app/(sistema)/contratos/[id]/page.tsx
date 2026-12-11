'use client';

import { BarraSalvar } from '@/components/BarraSalvar';
import { urlSalvo } from '@/lib/destaque';
import { useParams, useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { EscolherCliente } from '@/components/EscolherCliente';
import { Aviso, Botao, Cabecalho, Caixa, Campo, Selecao, Selo } from '@/components/ui';
import { Reajuste } from '@/components/Reajuste';
import { api, formatarMoeda, lerSessao } from '@/lib/api';

type Item = { itemId: string | null; descricao: string; quantidade: string; valorUnitario: string };
const num = (v: string) => Number(String(v).includes(',') ? String(v).replace(/\./g, '').replace(',', '.') : v) || 0;

export default function FormContrato() {
  const { id } = useParams<{ id: string }>();
  const novo = id === 'novo';
  const router = useRouter();
  const [f, setF] = useState<any>({
    clienteId: '',
    descricao: '',
    dataInicio: new Date().toISOString().slice(0, 10),
    dataFim: '',
    diaVencimento: 10,
    periodicidade: 'MENSAL',
    cobrarProporcional: true,
    notaFiscal: 'NENHUMA',
    indiceReajuste: 'NENHUM',
    percentualFixo: '',
    contaCobrancaId: '',
    diasParaSuspensao: '',
    observacoes: '',
    status: 'ATIVO',
  });
  const [itens, setItens] = useState<Item[]>([{ itemId: null, descricao: '', quantidade: '1', valorUnitario: '' }]);
  const [catalogo, setCatalogo] = useState<any[]>([]);
  const [contas, setContas] = useState<any[]>([]);
  const [parcelas, setParcelas] = useState<any[]>([]);
  const [info, setInfo] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [nfsePendente, setNfsePendente] = useState(false);
  useEffect(() => {
    api('/nfse/config')
      .then((c) => setNfsePendente(!!c.pendencias?.length))
      .catch(() => undefined);
  }, []);

  const [versao, setVersao] = useState(0);
  const podeAlterar = ['ADMIN', 'FINANCEIRO'].includes(lerSessao()?.usuario.perfil ?? '');

  useEffect(() => {
    api('/itens?porPagina=100').then((r) => setCatalogo(r.dados));
    api('/contas-bancarias').then((r) => setContas(r.filter((c: any) => c.ativo)));
    if (novo) return;
    api(`/contratos/${id}`).then((c) => {
      setInfo(c);
      setF({ ...c, dataFim: c.dataFim ?? '', percentualFixo: c.percentualFixo ?? '', contaCobrancaId: c.contaCobrancaId ?? '', diasParaSuspensao: c.diasParaSuspensao ?? '', observacoes: c.observacoes ?? '' });
      setItens(c.itens.map((i: any) => ({ itemId: i.itemId, descricao: i.descricao, quantidade: i.quantidade, valorUnitario: i.valorUnitario })));
    });
    api(`/lancamentos?contratoId=${id}&porPagina=24`).then((r) => setParcelas(r.dados));
  }, [id, novo, versao]);

  const total = itens.reduce((s, i) => s + num(i.quantidade) * num(i.valorUnitario), 0);
  const setItem = (n: number, campos: Partial<Item>) => setItens(itens.map((i, k) => (k === n ? { ...i, ...campos } : i)));

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setOk('');
    setCampos({});
    const corpo: any = {
      descricao: f.descricao,
      dataInicio: f.dataInicio,
      dataFim: f.dataFim || null,
      diaVencimento: Number(f.diaVencimento),
      periodicidade: f.periodicidade,
      cobrarProporcional: f.cobrarProporcional,
      notaFiscal: f.notaFiscal,
      indiceReajuste: f.indiceReajuste,
      percentualFixo: f.indiceReajuste === 'FIXO' ? f.percentualFixo : null,
      contaCobrancaId: f.contaCobrancaId || null,
      diasParaSuspensao: f.diasParaSuspensao ? Number(f.diasParaSuspensao) : null,
      observacoes: f.observacoes || null,
      itens,
    };
    if (novo) corpo.clienteId = f.clienteId;
    else corpo.status = f.status;
    try {
      const c = await api(novo ? '/contratos' : `/contratos/${id}`, { metodo: novo ? 'POST' : 'PATCH', corpo });
      // Volta para a lista com o contrato selecionado; a lista mostra o aviso "salvo".
      router.push(urlSalvo('/contratos', c.id));
    } catch (e: any) {
      setErro(e.message);
      setCampos(e.campos ?? {});
    }
  }

  return (
    <form onSubmit={salvar} className="space-y-6">
      <Cabecalho titulo={novo ? 'Novo contrato' : `Contrato ${info?.numero ?? ''}`}>
        <Botao type="button" variante="secundario" onClick={() => router.push('/contratos')}>
          Voltar
        </Botao>
      </Cabecalho>
      <Aviso>{erro}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-4">
        {novo ? (
          <EscolherCliente className="md:col-span-2" valor={f.clienteId} aoEscolher={(p) => setF({ ...f, clienteId: p?.id ?? '' })} />
        ) : (
          <div className="text-sm md:col-span-2">
            <span className="mb-1 block font-medium text-slate-700">Cliente</span>
            {info?.cliente?.nomeFantasia || info?.cliente?.nome}
          </div>
        )}
        <Campo className="md:col-span-2" rotulo="Descrição" required value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} erro={campos.descricao} />
        <Campo rotulo="Início" type="date" required value={f.dataInicio} onChange={(e) => setF({ ...f, dataInicio: e.target.value })} />
        <Campo rotulo="Fim (opcional)" type="date" value={f.dataFim} onChange={(e) => setF({ ...f, dataFim: e.target.value })} erro={campos.dataFim} />
        <Selecao rotulo="Periodicidade" value={f.periodicidade} onChange={(e) => setF({ ...f, periodicidade: e.target.value })}>
          {Object.entries({ MENSAL: 'Mensal', BIMESTRAL: 'Bimestral', TRIMESTRAL: 'Trimestral', SEMESTRAL: 'Semestral', ANUAL: 'Anual' }).map(([v, r]) => (
            <option key={v} value={v}>
              {r}
            </option>
          ))}
        </Selecao>
        <Campo rotulo="Dia do vencimento" type="number" min={1} max={31} required value={f.diaVencimento} onChange={(e) => setF({ ...f, diaVencimento: e.target.value })} />
        <Selecao rotulo="Banco de cobrança" value={f.contaCobrancaId} onChange={(e) => setF({ ...f, contaCobrancaId: e.target.value })}>
          <option value="">Padrão (do cliente ou da empresa)</option>
          {contas.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nome}
            </option>
          ))}
        </Selecao>
        <Selecao rotulo="Reajuste anual" value={f.indiceReajuste} onChange={(e) => setF({ ...f, indiceReajuste: e.target.value })}>
          <option value="NENHUM">Sem reajuste</option>
          <option value="IPCA">IPCA</option>
          <option value="IGPM">IGP-M</option>
          <option value="FIXO">Percentual fixo</option>
        </Selecao>
        {f.indiceReajuste === 'FIXO' && <Campo rotulo="Percentual (%)" value={f.percentualFixo} onChange={(e) => setF({ ...f, percentualFixo: e.target.value })} erro={campos.percentualFixo} />}
        <Campo rotulo="Suspender após (dias de atraso)" type="number" value={f.diasParaSuspensao} onChange={(e) => setF({ ...f, diasParaSuspensao: e.target.value })} />
        {!novo && (
          <Selecao rotulo="Situação" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
            <option value="ATIVO">Ativo</option>
            <option value="SUSPENSO">Suspenso</option>
            <option value="ENCERRADO">Encerrado</option>
          </Selecao>
        )}
        <div className="flex items-end md:col-span-2">
          <Caixa rotulo="Cobrar proporcional no primeiro mês" marcado={f.cobrarProporcional} onChange={(v) => setF({ ...f, cobrarProporcional: v })} />
        </div>
        <div className="md:col-span-2">
          <Selecao rotulo="Nota fiscal com o boleto" value={f.notaFiscal} onChange={(e) => setF({ ...f, notaFiscal: e.target.value })}>
            <option value="NENHUMA">Não emitir nota</option>
            <option value="NFSE">NFS-e (nota de serviço)</option>
            <option value="NFE" disabled>
              NF-e (em breve)
            </option>
            <option value="NFCE" disabled>
              NFC-e (em breve)
            </option>
          </Selecao>
          <p className="mt-1 text-xs text-slate-500">
            {f.notaFiscal === 'NFSE' ? 'Cada mensalidade sai com o boleto e a NFS-e juntos, e o número da nota vai no e-mail.' : 'Dá para emitir a nota depois, em Contas a receber.'}
          </p>
          {f.notaFiscal === 'NFSE' && nfsePendente && (
            <p className="mt-1 text-xs text-amber-700">
              A NFS-e ainda não está configurada.{' '}
              <a href="/fiscal/nfse?aba=config" className="underline">
                Configurar agora
              </a>
            </p>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-3 font-medium">Itens cobrados</h2>
        {campos.itens && <Aviso fixo>{campos.itens}</Aviso>}
        <div className="space-y-2">
          {itens.map((i, n) => (
            <div key={n} className="grid items-end gap-2 md:grid-cols-12">
              <Selecao
                rotulo={n === 0 ? 'Do catálogo' : ''}
                className="md:col-span-3"
                value={i.itemId ?? ''}
                onChange={(e) => {
                  const c = catalogo.find((x) => x.id === e.target.value);
                  setItem(n, c ? { itemId: c.id, descricao: c.descricao, valorUnitario: Number(c.preco).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) } : { itemId: null });
                }}
              >
                <option value="">Livre</option>
                {catalogo.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.codigo} · {c.descricao}
                  </option>
                ))}
              </Selecao>
              <Campo rotulo={n === 0 ? 'Descrição' : ''} className="md:col-span-4" required value={i.descricao} onChange={(e) => setItem(n, { descricao: e.target.value })} />
              <Campo rotulo={n === 0 ? 'Qtd.' : ''} className="md:col-span-1" value={i.quantidade} onChange={(e) => setItem(n, { quantidade: e.target.value })} />
              <Campo rotulo={n === 0 ? 'Valor unitário' : ''} className="md:col-span-2" required value={i.valorUnitario} onChange={(e) => setItem(n, { valorUnitario: e.target.value })} />
              <div className="py-2 text-right text-sm md:col-span-1">{formatarMoeda(num(i.quantidade) * num(i.valorUnitario))}</div>
              <button type="button" className="py-2 text-sm text-red-600 md:col-span-1" onClick={() => setItens(itens.filter((_, k) => k !== n))} disabled={itens.length === 1}>
                Remover
              </button>
            </div>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <button type="button" className="text-sm text-marca underline" onClick={() => setItens([...itens, { itemId: null, descricao: '', quantidade: '1', valorUnitario: '' }])}>
            + Adicionar item
          </button>
          <div className="font-medium">Total por período: {formatarMoeda(total)}</div>
        </div>
      </section>

      {!novo && <Reajuste contratoId={id} podeAlterar={podeAlterar} aoAplicar={() => setVersao((v) => v + 1)} />}

      {!novo && (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="mb-3 font-medium">Parcelas</h2>
          <table className="tabela-cartoes w-full text-sm">
            <tbody>
              {parcelas.map((p) => (
                <tr key={p.id} className="border-t">
                  <td className="py-2">{p.descricao}</td>
                  <td className="py-2">vence {new Date(p.vencimento + 'T12:00').toLocaleDateString('pt-BR')}</td>
                  <td className="py-2 text-right">{formatarMoeda(p.valor)}</td>
                  <td className="py-2 text-right">
                    <Selo texto={p.status} cor={p.status === 'PAGO' ? 'verde' : p.status === 'CANCELADO' ? 'cinza' : 'azul'} />
                  </td>
                </tr>
              ))}
              {!parcelas.length && (
                <tr>
                  <td className="py-2 text-slate-500">As parcelas são geradas automaticamente todo dia às 6h.</td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      <BarraSalvar>
          <Botao type="button" variante="secundario" onClick={() => router.push('/contratos')}>
            Voltar
          </Botao>
          <Botao>Salvar</Botao>
      </BarraSalvar>
    </form>
  );
}
