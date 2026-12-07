'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Paginacao, Selecao, Selo } from '@/components/ui';
import { api, formatarMoeda, lerSessao } from '@/lib/api';

const dataBr = (d?: string | null) => (d ? new Date(d + 'T12:00').toLocaleDateString('pt-BR') : '');
const hoje = () => new Date().toISOString().slice(0, 10);

export default function Cobrancas() {
  const [status, setStatus] = useState('ABERTO');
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
    setPessoaId(new URLSearchParams(window.location.search).get('pessoaId'));
  }, []);
  const carregar = () => api(`/lancamentos?tipo=RECEBER&status=${status}&pagina=${pagina}${pessoaId ? `&pessoaId=${pessoaId}` : ''}`).then(setRes);
  useEffect(() => {
    if (pessoaId !== undefined) carregar();
  }, [status, pagina, pessoaId]);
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

  const copiar = (texto: string, oque: string) => navigator.clipboard.writeText(texto).then(() => setAviso({ tipo: 'ok', texto: `${oque} copiado.` }));

  return (
    <>
      <Cabecalho titulo="Cobranças">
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
      <div className="my-4 flex flex-wrap items-end justify-between gap-3">
        <Selecao
          rotulo="Mostrar"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPagina(1);
          }}
        >
          <option value="ABERTO">Em aberto</option>
          <option value="VENCIDO">Vencidas</option>
          <option value="PAGO">Pagas</option>
          <option value="CANCELADO">Canceladas</option>
        </Selecao>
        <div className="text-sm text-slate-600">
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
                    {l.status === 'PAGO' && <div className="text-xs text-green-700">pago {dataBr(l.pagoEm)}</div>}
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
                  Nada por aqui.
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
