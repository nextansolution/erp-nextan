'use client';

import { useCallback, useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Campo, Selo } from '@/components/ui';
import { BarraIa, Situacao } from '@/components/BarraIa';
import { api, ErroApi, formatarMoeda } from '@/lib/api';

const RECURSOS: Record<string, string> = { ASSISTENTE: 'Assistente (tela)', WHATSAPP: 'WhatsApp da equipe', SUGESTAO_FISCAL: 'Sugestão fiscal', MIGRACAO: 'Importar dados' };
const ORIGENS: Record<string, string> = { FRANQUIA: 'Franquia', EXTRA: 'Pacote extra', LIVRE: 'Sem limite', EXCEDIDO: 'Acima do limite' };
const numero = (n: number | string) => Number(n).toLocaleString('pt-BR');
const dolar = (n: number | string) => {
  const v = Number(n);
  const casas = Math.abs(v) < 1 ? 4 : 2;
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'USD', minimumFractionDigits: casas, maximumFractionDigits: casas });
};
const nomeMes = (m: string) => {
  const [a, mm] = m.split('-').map(Number);
  return new Date(a, mm - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
};

type Linha = { mensagens: number; tokens: number | string; custoUsd?: string };

/** Configurações > Uso de IA: quanto a empresa usou do plano de IA e, para a NEXTAN, o plano de cada empresa cliente. */
export default function UsoIa() {
  const [p, setP] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [todas, setTodas] = useState(false);

  const carregar = useCallback(() => {
    api('/uso-ia')
      .then(setP)
      .catch((e) => setErro(e.message));
  }, []);
  useEffect(carregar, [carregar]);

  if (erro) return <Aviso>{erro}</Aviso>;
  if (!p) return <p className="text-sm text-slate-500">Carregando…</p>;
  const s: Situacao = p.situacao;

  return (
    <div className="space-y-6">
      <Cabecalho titulo="Uso de IA" />
      <p className="text-sm text-slate-600">
        Cada pergunta ao assistente, mensagem no WhatsApp do ERP ou sugestão fiscal conta como <b>1 mensagem de IA</b>. O plano da empresa traz uma franquia de mensagens por mês, que renova todo dia 1º. Se ela
        acabar, as mensagens de pacotes extras são usadas; sem elas, os recursos de IA param até a renovação, e o resto do ERP continua normal.
      </p>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-3 font-medium">Este mês</h2>
        <BarraIa situacao={s} completa />
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <Numero titulo="Mensagens de IA no mês" valor={numero(p.total.mensagens)} />
        <Numero titulo="Tokens no mês" valor={numero(p.total.tokens)} dica="Pedaços de texto lidos e escritos pelo Claude. É por eles que a Anthropic cobra." />
        {p.plataforma ? (
          <Numero titulo="Custo estimado no mês" valor={formatarMoeda(p.total.custoReais)} dica={`${dolar(p.total.custoUsd)} pela tabela da Anthropic, dólar a ${formatarMoeda(p.total.cotacao)}. A fatura oficial é a do console da Anthropic.`} />
        ) : (
          <Numero titulo="Pacotes extras disponíveis" valor={`${numero(s.saldoExtra)} mensagens`} />
        )}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Tabela titulo="Por recurso" coluna="Recurso" linhas={p.porRecurso.map((r: any) => ({ ...r, nome: RECURSOS[r.recurso] ?? r.recurso }))} custo={p.plataforma} />
        <Tabela titulo="Por pessoa" coluna="Pessoa" linhas={p.porUsuario.map((r: any) => ({ ...r, nome: r.usuario }))} custo={p.plataforma} />
      </div>

      <Tabela titulo="Últimos meses" coluna="Mês" linhas={p.meses.map((r: any) => ({ ...r, nome: nomeMes(r.mes) }))} custo={p.plataforma} />

      <section>
        <h2 className="mb-2 font-medium">Últimas mensagens de IA</h2>
        {p.ultimas.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhum uso de IA neste mês.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="tabela-cartoes w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="p-3">Quando</th>
                  <th className="p-3">Recurso</th>
                  <th className="p-3">Pessoa</th>
                  <th className="p-3 text-right">Tokens</th>
                  {p.plataforma && <th className="p-3 text-right">Custo</th>}
                  <th className="p-3">Contou como</th>
                </tr>
              </thead>
              <tbody>
                {(todas ? p.ultimas : p.ultimas.slice(0, 8)).map((u: any, i: number) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="p-3">{new Date(u.criadoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
                    <td className="p-3">
                      {RECURSOS[u.recurso] ?? u.recurso}
                      {u.erro && <span className="ml-1 text-xs text-red-700">(falhou no meio)</span>}
                    </td>
                    <td className="p-3">{u.usuario ?? 'Sistema'}</td>
                    <td className="p-3 text-right">{numero(u.tokens)}</td>
                    {p.plataforma && <td className="p-3 text-right">{dolar(u.custoUsd)}</td>}
                    <td className="p-3">{ORIGENS[u.origem] ?? u.origem}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!todas && p.ultimas.length > 8 && (
          <Botao variante="secundario" className="mt-2" onClick={() => setTodas(true)}>
            Mostrar as últimas {p.ultimas.length}
          </Botao>
        )}
      </section>

      {p.plataforma && <PlanoEmpresas aoMudar={carregar} />}
    </div>
  );
}

function Numero({ titulo, valor, dica }: { titulo: string; valor: string; dica?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-sm text-slate-500">{titulo}</p>
      <p className="mt-1 text-2xl font-semibold">{valor}</p>
      {dica && <p className="mt-1 text-xs text-slate-500">{dica}</p>}
    </div>
  );
}

function Tabela({ titulo, coluna, linhas, custo }: { titulo: string; coluna: string; linhas: (Linha & { nome: string })[]; custo: boolean }) {
  return (
    <section>
      <h2 className="mb-2 font-medium">{titulo}</h2>
      {linhas.length === 0 ? (
        <p className="text-sm text-slate-500">Nada por aqui ainda.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="tabela-cartoes w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="p-3">{coluna}</th>
                <th className="p-3 text-right">Mensagens</th>
                <th className="p-3 text-right">Tokens</th>
                {custo && <th className="p-3 text-right">Custo</th>}
              </tr>
            </thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.nome} className="border-t border-slate-100">
                  <td className="p-3 first-letter:uppercase">{l.nome}</td>
                  <td className="p-3 text-right">{numero(l.mensagens)}</td>
                  <td className="p-3 text-right">{numero(l.tokens)}</td>
                  {custo && <td className="p-3 text-right">{dolar(l.custoUsd ?? 0)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Só a NEXTAN: franquia mensal e pacotes extras de cada empresa cliente. */
function PlanoEmpresas({ aoMudar }: { aoMudar: () => void }) {
  const [lista, setLista] = useState<any[] | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);
  const [rascunho, setRascunho] = useState<Record<string, { franquia: string; pacote: string }>>({});
  const [ocupado, setOcupado] = useState('');

  const carregar = useCallback(() => {
    api('/uso-ia/plataforma/empresas')
      .then((l) => {
        setLista(l);
        setRascunho(Object.fromEntries(l.map((e: any) => [e.id, { franquia: e.franquia === null ? '' : String(e.franquia), pacote: '' }])));
      })
      .catch((e) => setAviso({ tipo: 'erro', texto: e.message }));
  }, []);
  useEffect(carregar, [carregar]);

  async function acao(id: string, fn: () => Promise<unknown>, ok: string) {
    setAviso(null);
    setOcupado(id);
    try {
      await fn();
      setAviso({ tipo: 'ok', texto: ok });
      carregar();
      aoMudar();
    } catch (e) {
      setAviso({ tipo: 'erro', texto: e instanceof ErroApi ? e.message : 'Não foi possível salvar.' });
    } finally {
      setOcupado('');
    }
  }

  if (!lista) return null;
  return (
    <section className="space-y-3 rounded-xl border border-marca/30 bg-white p-4 shadow-sm sm:p-6">
      <div>
        <h2 className="font-medium">Plano de IA das empresas (só NEXTAN)</h2>
        <p className="text-sm text-slate-600">
          Franquia = mensagens de IA por mês incluídas no plano (deixe vazio para sem limite). Pacote extra = mensagens avulsas vendidas à parte, que não vencem e só são usadas quando a franquia do mês acaba.
          Use um número negativo para corrigir um pacote lançado errado.
        </p>
      </div>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      <ul className="divide-y divide-slate-100">
        {lista.map((e) => {
          const r = rascunho[e.id] ?? { franquia: '', pacote: '' };
          const mudarFranquia = (v: string) => setRascunho({ ...rascunho, [e.id]: { ...r, franquia: v.replace(/\D/g, '').slice(0, 7) } });
          return (
            <li key={e.id} className="space-y-3 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">{e.nomeFantasia || e.razaoSocial}</p>
                  <p className="text-xs text-slate-500">
                    {numero(e.usadasMes)} mensagens no mês · custo {formatarMoeda(e.custoReaisMes)} ({dolar(e.custoUsdMes)})
                  </p>
                </div>
                {e.bloqueado ? <Selo texto="Franquia esgotada" cor="vermelho" /> : e.franquia === null ? <Selo texto="Sem limite" cor="azul" /> : <Selo texto={`${numero(e.usadasFranquia)} de ${numero(e.franquia)}`} cor="verde" />}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex items-end gap-2">
                  <Campo rotulo="Franquia por mês" inputMode="numeric" placeholder="Sem limite" className="flex-1" value={r.franquia} onChange={(ev) => mudarFranquia(ev.target.value)} />
                  <Botao
                    variante="secundario"
                    disabled={ocupado === e.id || r.franquia === (e.franquia === null ? '' : String(e.franquia))}
                    onClick={() =>
                      acao(e.id, () => api(`/uso-ia/plataforma/empresas/${e.id}`, { metodo: 'PATCH', corpo: { iaFranquiaMensal: r.franquia === '' ? null : Number(r.franquia) } }), `Franquia de ${e.razaoSocial} alterada.`)
                    }
                  >
                    Salvar
                  </Botao>
                </div>
                <div className="flex items-end gap-2">
                  <Campo
                    rotulo={`Pacote extra (saldo: ${numero(e.saldoExtra)})`}
                    inputMode="numeric"
                    placeholder="Ex.: 500"
                    className="flex-1"
                    value={r.pacote}
                    onChange={(ev) => setRascunho({ ...rascunho, [e.id]: { ...r, pacote: ev.target.value.replace(/[^\d-]/g, '').slice(0, 8) } })}
                  />
                  <Botao
                    variante="secundario"
                    disabled={ocupado === e.id || !Number(r.pacote)}
                    onClick={() => acao(e.id, () => api(`/uso-ia/plataforma/empresas/${e.id}/pacote`, { metodo: 'POST', corpo: { mensagens: Number(r.pacote) } }), `Pacote lançado para ${e.razaoSocial}.`)}
                  >
                    Lançar
                  </Botao>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
