'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Paginacao, Selo } from '@/components/ui';
import { copiarTexto, NAO_COPIOU } from '@/lib/copiar';
import { api, formatarMoeda, lerSessao } from '@/lib/api';

const dataBr = (d?: string | null) => (d ? new Date(d + 'T12:00').toLocaleDateString('pt-BR') : '');
const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const somarDias = (d: string, n: number) => new Date(Date.parse(d + 'T12:00Z') + n * 864e5).toISOString().slice(0, 10);
const diasEntre = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00Z') - Date.parse(a + 'T12:00Z')) / 864e5);

/** Cobrança cuida só do que precisa de ação: o que já venceu e o que vence logo. O resto fica em Contas a receber. */
const FILTROS: Record<string, { rotulo: string; query: () => string }> = {
  VENCIDAS: { rotulo: 'Vencidas', query: () => 'status=VENCIDO' },
  SEMANA: { rotulo: 'Vencem em 7 dias', query: () => `status=ABERTO&de=${hoje()}&ate=${somarDias(hoje(), 7)}` },
  MES: { rotulo: 'Vencem em 30 dias', query: () => `status=ABERTO&de=${hoje()}&ate=${somarDias(hoje(), 30)}` },
};

export default function Cobrancas() {
  const [filtro, setFiltro] = useState('VENCIDAS');
  const [resumo, setResumo] = useState({ vencido: '0', clientes: 0, semana: '0' });
  const [pagina, setPagina] = useState(1);
  const [res, setRes] = useState<{ dados: any[]; total: number; soma: string; porPagina: number }>({ dados: [], total: 0, soma: '0', porPagina: 50 });
  const [contas, setContas] = useState<any[]>([]);
  const [banco, setBanco] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const admin = lerSessao()?.usuario.perfil === 'ADMIN';

  // Vindo do relatório de inadimplência: mostra só as contas daquele cliente.
  const [pessoaId, setPessoaId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const f = q.get('filtro');
    if (f && f in FILTROS) setFiltro(f);
    setPessoaId(q.get('pessoaId'));
  }, []);
  const carregar = () => {
    api(`/lancamentos?tipo=RECEBER&${FILTROS[filtro].query()}&pagina=${pagina}${pessoaId ? `&pessoaId=${pessoaId}` : ''}`).then(setRes);
    Promise.all([
      api('/lancamentos?tipo=RECEBER&status=VENCIDO&porPagina=1'),
      api('/relatorios/inadimplencia'),
      api(`/lancamentos?tipo=RECEBER&porPagina=1&${FILTROS.SEMANA.query()}`),
    ]).then(([v, i, s]) => setResumo({ vencido: v.soma, clientes: i.clientes?.length ?? 0, semana: s.soma }));
  };
  useEffect(() => {
    if (pessoaId !== undefined) carregar();
  }, [filtro, pagina, pessoaId]);
  useEffect(() => {
    api('/contas-bancarias').then((r) => setContas(r.filter((c: any) => c.ativo)));
  }, []);

  async function acao(id: string, fn: () => Promise<any>, sucesso: string | ((r: any) => string)) {
    setAviso(null);
    setOcupado(id);
    try {
      const r = await fn();
      setAviso(r?.status === 'ERRO' ? { tipo: 'erro', texto: `Não deu certo: ${r.erro}` } : { tipo: 'ok', texto: typeof sucesso === 'function' ? sucesso(r) : sucesso });
      carregar();
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(null);
    }
  }

  const copiar = async (texto: string, oque: string) =>
    setAviso((await copiarTexto(texto)) ? { tipo: 'ok', texto: `Copiado: ${oque}.` } : { tipo: 'erro', texto: NAO_COPIOU });

  return (
    <>
      <Cabecalho titulo="Cobrança">
        {admin && (
          <Botao
            variante="secundario"
            disabled={ocupado === 'rotina'}
            onClick={() =>
              acao(
                'rotina',
                () => api('/rotinas/cobranca', { metodo: 'POST', corpo: {} }),
                (r) =>
                  `Rotina: ${r.geradas} parcela(s) gerada(s), ${r.emitidas} cobrança(s) emitida(s), ${r.suspensos} contrato(s) suspenso(s)` +
                  (r.falhas ? `, ${r.falhas} falha(s) na emissão.` : '.'),
              )
            }
          >
            Rodar rotina agora
          </Botao>
        )}
      </Cabecalho>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      <div className="my-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        {[
          { rotulo: 'Vencido', valor: formatarMoeda(resumo.vencido), cor: Number(resumo.vencido) > 0 ? 'text-red-700' : '' },
          { rotulo: 'Clientes em atraso', valor: String(resumo.clientes), cor: '' },
          { rotulo: 'Vence em 7 dias', valor: formatarMoeda(resumo.semana), cor: '' },
        ].map((c) => (
          <div key={c.rotulo} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm last:col-span-2 lg:last:col-span-1">
            <div className="text-sm text-slate-500">{c.rotulo}</div>
            <div className={`mt-1 text-lg font-bold md:text-xl ${c.cor}`}>{c.valor}</div>
          </div>
        ))}
      </div>
      <p className="mb-4 text-sm text-slate-500">
        Aqui ficam só as contas que precisam de cobrança. Para ver tudo o que a empresa tem a receber, use{' '}
        <Link href="/receber" className="text-marca underline">
          Contas a receber
        </Link>
        . Em breve: régua de cobrança automática por WhatsApp e e-mail.
      </p>
      <div className="-mx-4 mb-4 flex items-end justify-between gap-3 overflow-x-auto border-b border-slate-200 px-4 md:mx-0 md:px-0">
        <div className="flex gap-1 md:gap-3">
          {Object.entries(FILTROS).map(([k, f]) => (
            <button
              key={k}
              onClick={() => {
                setFiltro(k);
                setPagina(1);
              }}
              className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2 text-sm ${filtro === k ? 'border-marca font-semibold text-marca' : 'border-transparent text-slate-500 hover:text-slate-900'}`}
            >
              {f.rotulo}
            </button>
          ))}
        </div>
        <div className="hidden shrink-0 pb-2 text-sm text-slate-600 sm:block">
          Total: <span className="font-semibold">{formatarMoeda(res.soma)}</span>
        </div>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Cliente</th>
              <th className="p-3">Descrição</th>
              <th className="p-3">Vencimento</th>
              <th className="p-3 text-right">Valor</th>
              <th className="p-3">Boleto/Pix</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {res.dados.map((l) => {
              const vencido = l.status === 'ABERTO' && l.vencimento < hoje();
              const c = l.cobranca;
              return (
                <tr key={l.id} className="border-t align-top">
                  <td className="p-3">{l.pessoa.nomeFantasia || l.pessoa.nome}</td>
                  <td className="p-3">{l.descricao}</td>
                  <td className={`p-3 ${vencido ? 'font-medium text-red-700' : ''}`}>
                    {dataBr(l.vencimento)}
                    <div className="text-xs">
                      {vencido ? `${diasEntre(l.vencimento, hoje())} dia(s) de atraso` : l.vencimento === hoje() ? 'vence hoje' : `em ${diasEntre(hoje(), l.vencimento)} dia(s)`}
                    </div>
                  </td>
                  <td className="p-3 text-right">{formatarMoeda(l.valorPago ?? l.valor)}</td>
                  <td className="p-3">
                    {c ? (
                      <div className="space-y-1">
                        <Selo texto={`${c.status} · ${contas.find((x) => x.id === l.contaBancariaId)?.nome ?? c.provedor}`} cor={c.status === 'PAGA' ? 'verde' : c.status === 'ERRO' ? 'vermelho' : 'azul'} />
                        {c.status === 'EMITIDA' && (
                          <div className="flex gap-2 text-xs">
                            {c.linhaDigitavel && (
                              <button type="button" className="text-marca underline" onClick={() => copiar(c.linhaDigitavel, 'Linha digitável')}>
                                Copiar boleto
                              </button>
                            )}
                            {c.pixCopiaCola && (
                              <button type="button" className="text-marca underline" onClick={() => copiar(c.pixCopiaCola, 'Pix copia e cola')}>
                                Copiar Pix
                              </button>
                            )}
                            {c.urlPdf && (
                              <a className="text-marca underline" href={c.urlPdf} target="_blank">
                                PDF
                              </a>
                            )}
                          </div>
                        )}
                        {c.status === 'ERRO' && <div className="text-xs text-red-700">{c.erro}</div>}
                        {l.email && (
                          <div className={`text-xs ${l.email.status === 'ENVIADA' ? 'text-slate-500' : 'text-red-700'}`} title={l.email.erro ?? l.email.para ?? ''}>
                            {l.email.status === 'ENVIADA'
                              ? `✉ enviado em ${new Date(l.email.criadoEm).toLocaleDateString('pt-BR')}`
                              : l.email.status === 'SEM_DESTINATARIO'
                                ? '✉ cliente sem e-mail'
                                : `✉ e-mail falhou: ${l.email.erro ?? ''}`}
                          </div>
                        )}
                        {l.respostasNaoLidas > 0 && (
                          <Link href={`/pessoas/${l.pessoa.id}#mensagens`} className="block text-xs font-semibold text-marca underline">
                            {l.respostasNaoLidas} resposta(s) do cliente
                          </Link>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-500">não emitido</span>
                    )}
                  </td>
                  <td className="p-3">
                    {l.status === 'ABERTO' && (
                      <div className="flex flex-col items-end gap-2">
                        <div className="flex gap-1">
                          <select className="rounded border px-1 py-1 text-xs" value={banco[l.id] ?? ''} onChange={(e) => setBanco({ ...banco, [l.id]: e.target.value })}>
                            <option value="">Banco padrão</option>
                            {contas.map((x) => (
                              <option key={x.id} value={x.id}>
                                {x.nome}
                              </option>
                            ))}
                          </select>
                          <Botao
                            className="!px-2 !py-1 text-xs"
                            disabled={ocupado === l.id}
                            onClick={() => acao(l.id, () => api(`/lancamentos/${l.id}/cobrar`, { metodo: 'POST', corpo: { contaBancariaId: banco[l.id] || null } }), (r) =>
                                r.envioEmail?.status === 'ENVIADA'
                                  ? `Cobrança emitida e enviada para ${r.envioEmail.para}.`
                                  : r.envioEmail
                                    ? `Cobrança emitida, mas o e-mail não foi: ${r.envioEmail.erro}`
                                    : 'Cobrança emitida.',
                              )}
                          >
                            {c?.status === 'EMITIDA' ? 'Reemitir' : 'Emitir'}
                          </Botao>
                        </div>
                        <div className="flex gap-3 text-xs">
                          {c?.status === 'EMITIDA' && (
                            <button
                              type="button"
                              className="text-marca underline"
                              disabled={ocupado === l.id}
                              onClick={() => acao(l.id, () => api(`/lancamentos/${l.id}/enviar-email`, { metodo: 'POST', corpo: {} }), (r) => (r.status === 'SEM_DESTINATARIO' ? 'Cliente sem e-mail de cobrança cadastrado.' : `Boleto enviado para ${r.para}.`))}
                            >
                              {l.email ? 'Reenviar e-mail' : 'Enviar por e-mail'}
                            </button>
                          )}
                          <button type="button" className="text-green-700 underline" onClick={() => acao(l.id, () => api(`/lancamentos/${l.id}/baixa`, { metodo: 'POST', corpo: {} }), 'Baixa registrada.')}>
                            Marcar como pago
                          </button>
                          <button
                            type="button"
                            className="text-red-700 underline"
                            onClick={() => confirm('Cancelar este lançamento e o boleto?') && acao(l.id, () => api(`/lancamentos/${l.id}/cancelar`, { metodo: 'POST' }), 'Lançamento cancelado.')}
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {!res.dados.length && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-slate-500">
                  {filtro === 'VENCIDAS' ? 'Nenhuma conta vencida. 🎉' : 'Nada vencendo neste período.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pessoaId && (
        <p className="mt-3 text-sm text-slate-600">
          Mostrando só um cliente.{' '}
          <button
            className="text-marca underline"
            onClick={() => {
              window.history.replaceState(null, '', '/cobrancas');
              setPessoaId(null);
              setPagina(1);
            }}
          >
            Ver todos
          </button>
        </p>
      )}
      <Paginacao pagina={pagina} total={res.total} porPagina={res.porPagina} ir={setPagina} />
    </>
  );
}
