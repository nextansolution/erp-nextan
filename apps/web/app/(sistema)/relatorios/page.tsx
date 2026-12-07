'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Botao, Cabecalho, Campo, Selecao } from '@/components/ui';
import { api, formatarMoeda, formatarTelefone } from '@/lib/api';
import { baixarCsv } from '@/lib/csv';

const ABAS = [
  { v: 'fluxo', r: 'Fluxo de caixa' },
  { v: 'inadimplencia', r: 'Inadimplência' },
  { v: 'receber', r: 'A receber' },
  { v: 'pagar', r: 'A pagar' },
];
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const dataBr = (d?: string | null) => (d ? new Date(d + 'T12:00').toLocaleDateString('pt-BR') : '');
const num = (v: string) => Number(v);
const mesesAtras = (m: number, fim = false) => {
  const [a, mm] = hoje().split('-').map(Number);
  const d = new Date(Date.UTC(a, mm - 1 + m + (fim ? 1 : 0), fim ? 0 : 1));
  return d.toISOString().slice(0, 10);
};
const nomePeriodo = (p: string, agrupar: string) =>
  agrupar === 'mes'
    ? (([m, a]) => m.charAt(0).toUpperCase() + m.slice(1) + '/' + a)(new Date(p + 'T12:00').toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }).replace('.', '').split(' de '))
    : agrupar === 'semana' ? `Semana de ${dataBr(p)}` : dataBr(p);

function Tile({ rotulo, valor, cor = '' }: { rotulo: string; valor: string; cor?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-sm text-slate-500">{rotulo}</div>
      <div className={`mt-1 text-lg font-bold md:text-xl ${cor}`}>{valor}</div>
    </div>
  );
}

function Periodo({ de, ate, mudar, extra }: { de: string; ate: string; mudar: (de: string, ate: string) => void; extra?: React.ReactNode }) {
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 md:flex md:flex-wrap md:items-end">
      <Campo rotulo="De" type="date" value={de} onChange={(e) => mudar(e.target.value, ate)} className="md:w-44" />
      <Campo rotulo="Até" type="date" value={ate} onChange={(e) => mudar(de, e.target.value)} className="md:w-44" />
      {extra}
    </div>
  );
}

function Fluxo() {
  const [f, setF] = useState({ de: mesesAtras(-2), ate: mesesAtras(3, true), agrupar: 'mes' });
  const [r, setR] = useState<any>(null);
  useEffect(() => {
    if (f.de && f.ate && f.de <= f.ate) api(`/relatorios/fluxo-caixa?${new URLSearchParams(f)}`).then(setR);
  }, [f]);
  const csv = () =>
    baixarCsv(
      'fluxo-de-caixa.csv',
      ['Período', 'Entradas realizadas', 'Saídas realizadas', 'Entradas previstas', 'Saídas previstas', 'Saldo', 'Saldo acumulado'],
      r.periodos.map((p: any) => [p.periodo, num(p.entradasRealizadas), num(p.saidasRealizadas), num(p.entradasPrevistas), num(p.saidasPrevistas), num(p.saldo), num(p.saldoAcumulado)]),
    );
  return (
    <>
      <Periodo
        de={f.de}
        ate={f.ate}
        mudar={(de, ate) => setF({ ...f, de, ate })}
        extra={
          <Selecao rotulo="Agrupar por" value={f.agrupar} onChange={(e) => setF({ ...f, agrupar: e.target.value })} className="col-span-2 md:w-40">
            <option value="mes">Mês</option>
            <option value="semana">Semana</option>
            <option value="dia">Dia</option>
          </Selecao>
        }
      />
      {r && (
        <>
          {(num(r.atrasados.receber) > 0 || num(r.atrasados.pagar) > 0) && (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Fora do previsto: {formatarMoeda(r.atrasados.receber)} a receber e {formatarMoeda(r.atrasados.pagar)} a pagar já vencidos e em aberto.
            </p>
          )}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="tabela-cartoes w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="p-3">Período</th>
                  <th className="p-3 text-right">Recebido</th>
                  <th className="p-3 text-right">Pago</th>
                  <th className="p-3 text-right">A receber</th>
                  <th className="p-3 text-right">A pagar</th>
                  <th className="p-3 text-right">Saldo</th>
                  <th className="p-3 text-right">Acumulado</th>
                </tr>
              </thead>
              <tbody>
                {r.periodos.map((p: any) => (
                  <tr key={p.periodo} className={`border-t ${p.periodo > r.hoje ? 'text-slate-600' : ''}`}>
                    <td className="p-3">{nomePeriodo(p.periodo, r.agrupar)}</td>
                    <td className="p-3 text-right text-green-700">{formatarMoeda(p.entradasRealizadas)}</td>
                    <td className="p-3 text-right">{formatarMoeda(p.saidasRealizadas)}</td>
                    <td className="p-3 text-right">{formatarMoeda(p.entradasPrevistas)}</td>
                    <td className="p-3 text-right">{formatarMoeda(p.saidasPrevistas)}</td>
                    <td className={`p-3 text-right font-medium ${num(p.saldo) < 0 ? 'text-red-700' : ''}`}>{formatarMoeda(p.saldo)}</td>
                    <td className={`p-3 text-right font-semibold ${num(p.saldoAcumulado) < 0 ? 'text-red-700' : ''}`}>{formatarMoeda(p.saldoAcumulado)}</td>
                  </tr>
                ))}
                {!r.periodos.length && (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-500">
                      Nada no período.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500">Recebido e pago contam pela data do pagamento; a receber e a pagar, pelo vencimento.</p>
          {r.periodos.length > 0 && (
            <Botao variante="secundario" className="mt-4 w-full md:w-auto" onClick={csv}>
              Baixar planilha (CSV)
            </Botao>
          )}
        </>
      )}
    </>
  );
}

function Inadimplencia() {
  const [r, setR] = useState<any>(null);
  useEffect(() => {
    api('/relatorios/inadimplencia').then(setR);
  }, []);
  if (!r) return null;
  const csv = () =>
    baixarCsv(
      'inadimplencia.csv',
      ['Cliente', 'Telefone', 'E-mail', 'Contas', 'Total', 'Vencimento mais antigo', 'Dias de atraso'],
      r.clientes.map((c: any) => [c.nomeFantasia || c.nome, c.telefone, c.email, c.qtde, num(c.total), c.maisAntigo, c.diasAtraso]),
    );
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3">
        <Tile rotulo="Total vencido" valor={formatarMoeda(r.total)} cor={num(r.total) > 0 ? 'text-red-700' : ''} />
        <Tile rotulo="Do total em aberto" valor={`${r.percentualDaCarteira.replace('.', ',')}%`} />
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {r.faixas.map((f: any) => (
          <Tile key={f.faixa} rotulo={f.faixa} valor={formatarMoeda(f.valor)} />
        ))}
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Cliente</th>
              <th className="p-3">Telefone</th>
              <th className="p-3 text-right">Contas</th>
              <th className="p-3">Mais antigo</th>
              <th className="p-3 text-right">Atraso</th>
              <th className="p-3 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {r.clientes.map((c: any) => (
              <tr key={c.id} className="border-t">
                <td className="p-3">
                  <a href={`/cobrancas?pessoaId=${c.id}`} className="text-marca">
                    {c.nomeFantasia || c.nome}
                  </a>
                </td>
                <td className="p-3">{c.telefone ? <a href={`tel:${c.telefone}`}>{formatarTelefone(c.telefone)}</a> : ''}</td>
                <td className="p-3 text-right">{c.qtde}</td>
                <td className="p-3">{dataBr(c.maisAntigo)}</td>
                <td className={`p-3 text-right ${c.diasAtraso > 30 ? 'font-medium text-red-700' : ''}`}>{c.diasAtraso} dias</td>
                <td className="p-3 text-right font-semibold">{formatarMoeda(c.total)}</td>
              </tr>
            ))}
            {!r.clientes.length && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-slate-500">
                  Nenhum cliente com conta vencida. 🎉
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {r.clientes.length > 0 && (
        <Botao variante="secundario" className="mt-4 w-full md:w-auto" onClick={csv}>
          Baixar planilha (CSV)
        </Botao>
      )}
    </>
  );
}

function Agrupado({ tipo }: { tipo: 'RECEBER' | 'PAGAR' }) {
  const [f, setF] = useState({ de: mesesAtras(0), ate: mesesAtras(0, true), por: 'categoria', situacao: 'TODOS' });
  const [r, setR] = useState<any>(null);
  useEffect(() => {
    if (f.de && f.ate && f.de <= f.ate) api(`/relatorios/agrupado?${new URLSearchParams({ ...f, tipo })}`).then(setR);
  }, [f, tipo]);
  const quem = tipo === 'RECEBER' ? 'Cliente' : 'Fornecedor';
  const rotuloPor: Record<string, string> = { categoria: 'Categoria', pessoa: quem, mes: 'Mês' };
  const csv = () =>
    baixarCsv(
      `${tipo === 'RECEBER' ? 'a-receber' : 'a-pagar'}-por-${f.por}.csv`,
      [rotuloPor[f.por], 'Contas', 'Total', tipo === 'RECEBER' ? 'Recebido' : 'Pago', 'Em aberto', '%'],
      r.grupos.map((g: any) => [g.grupo, g.qtde, num(g.total), num(g.pago), num(g.aberto), num(g.percentual)]),
    );
  return (
    <>
      <Periodo
        de={f.de}
        ate={f.ate}
        mudar={(de, ate) => setF({ ...f, de, ate })}
        extra={
          <>
            <Selecao rotulo="Somar por" value={f.por} onChange={(e) => setF({ ...f, por: e.target.value })} className="md:w-40">
              <option value="categoria">Categoria</option>
              <option value="pessoa">{quem}</option>
              <option value="mes">Mês</option>
            </Selecao>
            <Selecao rotulo="Situação" value={f.situacao} onChange={(e) => setF({ ...f, situacao: e.target.value })} className="md:w-40">
              <option value="TODOS">Todas</option>
              <option value="ABERTO">Em aberto</option>
              <option value="VENCIDO">Vencidas</option>
              <option value="PAGO">{tipo === 'RECEBER' ? 'Recebidas' : 'Pagas'}</option>
            </Selecao>
          </>
        }
      />
      {r && (
        <>
          <div className="mb-4">
            <Tile rotulo={`Total ${tipo === 'RECEBER' ? 'a receber' : 'a pagar'} no período`} valor={formatarMoeda(r.total)} />
          </div>
          <ul className="space-y-2">
            {r.grupos.map((g: any) => (
              <li key={g.grupo} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-medium">{f.por === 'mes' ? nomePeriodo(g.grupo + '-01', 'mes') : g.grupo}</span>
                  <span className="shrink-0 font-semibold">{formatarMoeda(g.total)}</span>
                </div>
                {/* Barra de participação no total (uma série só, a legenda é o próprio texto). */}
                <div className="mt-2 h-2 rounded-full bg-slate-100" role="img" aria-label={`${g.percentual}% do total`}>
                  <div className="h-2 rounded-full bg-marca" style={{ width: `${Math.max(Number(g.percentual), 1)}%` }} />
                </div>
                <div className="mt-2 flex flex-wrap justify-between gap-x-4 text-xs text-slate-500">
                  <span>
                    {g.qtde} conta(s) · {g.percentual.replace('.', ',')}%
                  </span>
                  <span>
                    {tipo === 'RECEBER' ? 'recebido' : 'pago'} {formatarMoeda(g.pago)} · em aberto {formatarMoeda(g.aberto)}
                  </span>
                </div>
              </li>
            ))}
            {!r.grupos.length && <li className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">Nada no período.</li>}
          </ul>
          {r.grupos.length > 0 && (
            <Botao variante="secundario" className="mt-4 w-full md:w-auto" onClick={csv}>
              Baixar planilha (CSV)
            </Botao>
          )}
        </>
      )}
    </>
  );
}

function Relatorios() {
  const params = useSearchParams();
  const router = useRouter();
  const aba = params.get('aba') ?? 'fluxo';
  return (
    <>
      <Cabecalho titulo="Relatórios" />
      <div className="-mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-4 md:mx-0 md:px-0">
        {ABAS.map((a) => (
          <button
            key={a.v}
            onClick={() => router.replace(`/relatorios?aba=${a.v}`)}
            className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm ${aba === a.v ? 'border-marca font-semibold text-marca' : 'border-transparent text-slate-500 hover:text-slate-900'}`}
          >
            {a.r}
          </button>
        ))}
      </div>
      {aba === 'fluxo' && <Fluxo />}
      {aba === 'inadimplencia' && <Inadimplencia />}
      {aba === 'receber' && <Agrupado key="r" tipo="RECEBER" />}
      {aba === 'pagar' && <Agrupado key="p" tipo="PAGAR" />}
    </>
  );
}

export default function PaginaRelatorios() {
  return (
    <Suspense>
      <Relatorios />
    </Suspense>
  );
}
