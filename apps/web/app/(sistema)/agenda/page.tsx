'use client';

import { Bell, BellOff, ChevronLeft, ChevronRight, CircleAlert, MapPin, Plus, User } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import { BarraSalvar } from '@/components/BarraSalvar';
import { Dialogo } from '@/components/Dialogo';
import { EscolherCliente } from '@/components/EscolherCliente';
import { Microfone } from '@/components/Microfone';
import { Aviso, Botao, Caixa, Cabecalho, Campo, Selecao, Selo } from '@/components/ui';
import { api, ErroApi, lerSessao } from '@/lib/api';
import { useModulos } from '@/lib/modulos';

interface Compromisso {
  id: string;
  titulo: string;
  descricao: string | null;
  local: string | null;
  data: string;
  horaInicio: string | null;
  horaFim: string | null;
  diaInteiro: boolean;
  responsavelId: string;
  responsavel: string;
  pessoaId: string | null;
  pessoa: string | null;
  avisoMinutos: number | null;
  avisoEnviadoEm: string | null;
  avisoErro: string | null;
  status: 'AGENDADO' | 'CONCLUIDO' | 'CANCELADO';
}
type Responsavel = { id: string; nome: string; temWhatsapp: boolean };
interface Proposta {
  id: string;
  titulo: string;
  detalhes: string[];
  requisicao: { metodo: 'POST'; caminho: string; corpo: Record<string, unknown> };
  situacao?: 'confirmada' | 'descartada' | 'erro';
  erro?: string;
}

type Rascunho = {
  id?: string;
  titulo: string;
  data: string;
  horaInicio: string;
  horaFim: string;
  diaInteiro: boolean;
  responsavelId: string;
  pessoaId: string;
  local: string;
  descricao: string;
  aviso: string;
  status?: Compromisso['status'];
};

const AVISOS = [
  { v: '', r: 'Sem aviso' },
  { v: '0', r: 'Na hora' },
  { v: '15', r: '15 minutos antes' },
  { v: '30', r: '30 minutos antes' },
  { v: '60', r: '1 hora antes' },
  { v: '120', r: '2 horas antes' },
  { v: '1440', r: '1 dia antes' },
];
const DIAS = 7;

const hojeSp = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const somarDias = (d: string, n: number) => {
  const [a, m, dia] = d.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, dia + n)).toISOString().slice(0, 10);
};
const comoData = (d: string) => new Date(`${d}T12:00:00`);
const diaLongo = (d: string) => {
  const t = comoData(d).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const diaCurto = (d: string) => comoData(d).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
const textoAviso = (min: number | null) => AVISOS.find((a) => a.v === (min === null ? '' : String(min)))?.r.replace(' antes', '') ?? `${min} min`;

/** Agenda da equipe: o que está marcado nos próximos dias, marcar falando, e aviso no WhatsApp. */
export default function Agenda() {
  const sessao = lerSessao();
  const podeEscrever = sessao?.usuario.perfil !== 'LEITURA';
  const { ligado } = useModulos();
  const comWhatsapp = ligado('whatsapp');
  const [inicio, setInicio] = useState(hojeSp());
  const [soMeus, setSoMeus] = useState(false);
  const [lista, setLista] = useState<Compromisso[] | null>(null);
  const [responsaveis, setResponsaveis] = useState<Responsavel[]>([]);
  const [editando, setEditando] = useState<Rascunho | null>(null);
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [destaque, setDestaque] = useState('');

  // "Marcar falando": o assistente entende e devolve a proposta para confirmar.
  const [iaAtiva, setIaAtiva] = useState(false);
  const [pedido, setPedido] = useState('');
  const [pensando, setPensando] = useState(false);
  const [resposta, setResposta] = useState('');
  const [propostas, setPropostas] = useState<Proposta[]>([]);

  const fim = somarDias(inicio, DIAS - 1);
  const hoje = hojeSp();

  async function carregar() {
    const q = new URLSearchParams({ de: inicio, ate: fim });
    if (soMeus && sessao) q.set('responsavelId', sessao.usuario.id);
    try {
      setLista((await api<{ dados: Compromisso[] }>(`/agenda?${q}`)).dados);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Não foi possível carregar a agenda.');
    }
  }

  useEffect(() => {
    carregar();
  }, [inicio, soMeus]);

  useEffect(() => {
    api<Responsavel[]>('/agenda/responsaveis').then(setResponsaveis).catch(() => {});
    api<{ ativo: boolean }>('/assistente/status')
      .then((s) => setIaAtiva(s.ativo))
      .catch(() => setIaAtiva(false));
  }, []);

  function novo(data = inicio < hoje ? hoje : inicio) {
    setCampos({});
    setErro('');
    setEditando({ titulo: '', data, horaInicio: '', horaFim: '', diaInteiro: false, responsavelId: sessao?.usuario.id ?? '', pessoaId: '', local: '', descricao: '', aviso: '30' });
  }

  function abrir(c: Compromisso) {
    setCampos({});
    setErro('');
    setEditando({
      id: c.id,
      titulo: c.titulo,
      data: c.data,
      horaInicio: c.horaInicio ?? '',
      horaFim: c.horaFim ?? '',
      diaInteiro: c.diaInteiro,
      responsavelId: c.responsavelId,
      pessoaId: c.pessoaId ?? '',
      local: c.local ?? '',
      descricao: c.descricao ?? '',
      aviso: c.avisoMinutos === null ? '' : String(c.avisoMinutos),
      status: c.status,
    });
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setOcupado(true);
    setCampos({});
    setErro('');
    const corpo = {
      titulo: editando.titulo,
      data: editando.data,
      horaInicio: editando.diaInteiro ? null : editando.horaInicio || null,
      horaFim: editando.diaInteiro ? null : editando.horaFim || null,
      diaInteiro: editando.diaInteiro,
      responsavelId: editando.responsavelId || null,
      pessoaId: editando.pessoaId || null,
      local: editando.local,
      descricao: editando.descricao,
      avisoMinutos: editando.aviso === '' ? null : Number(editando.aviso),
    };
    try {
      const c = await api<{ id: string }>(editando.id ? `/agenda/${editando.id}` : '/agenda', { metodo: editando.id ? 'PUT' : 'POST', corpo });
      setEditando(null);
      irPara(editando.data, c.id);
    } catch (e) {
      if (e instanceof ErroApi) {
        setCampos(e.campos);
        setErro(e.message);
      } else setErro('Não foi possível salvar.');
    } finally {
      setOcupado(false);
    }
  }

  async function mudarStatus(acao: 'concluir' | 'cancelar') {
    if (!editando?.id) return;
    setOcupado(true);
    try {
      await api(`/agenda/${editando.id}/${acao}`, { metodo: 'POST' });
      setEditando(null);
      carregar();
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Não foi possível alterar.');
    } finally {
      setOcupado(false);
    }
  }

  /** Mostra a semana do compromisso salvo, com ele em destaque. */
  function irPara(data: string, id: string) {
    setDestaque(id);
    setTimeout(() => setDestaque(''), 4000);
    if (data < inicio || data > fim) setInicio(data);
    else carregar();
  }

  async function pedirAoAssistente(e?: FormEvent) {
    e?.preventDefault();
    const t = pedido.trim();
    if (!t || pensando) return;
    setPensando(true);
    setResposta('');
    setPropostas([]);
    try {
      const r = await api<{ resposta: string; propostas: Proposta[] }>('/assistente/conversar', { metodo: 'POST', corpo: { mensagens: [{ papel: 'usuario', texto: t }] } });
      setResposta(r.resposta);
      setPropostas(r.propostas);
      if (r.propostas.length) setPedido('');
    } catch (e) {
      setResposta(e instanceof ErroApi ? e.message : 'Não foi possível falar com o assistente.');
    } finally {
      setPensando(false);
    }
  }

  async function confirmar(p: Proposta) {
    try {
      const c = await api<any>(p.requisicao.caminho, { metodo: p.requisicao.metodo, corpo: p.requisicao.corpo });
      setPropostas((ps) => ps.map((x) => (x.id === p.id ? { ...x, situacao: 'confirmada', erro: undefined } : x)));
      if (c?.id && typeof p.requisicao.corpo.data === 'string') irPara(p.requisicao.corpo.data, c.id);
      else carregar();
    } catch (e) {
      setPropostas((ps) => ps.map((x) => (x.id === p.id ? { ...x, situacao: 'erro', erro: e instanceof ErroApi ? e.message : 'Não foi possível gravar.' } : x)));
    }
  }

  const dias = Array.from({ length: DIAS }, (_, i) => somarDias(inicio, i));
  const set = <K extends keyof Rascunho>(k: K, v: Rascunho[K]) => setEditando((x) => (x ? { ...x, [k]: v } : x));
  const respEscolhido = responsaveis.find((r) => r.id === editando?.responsavelId);

  return (
    <div className="space-y-5">
      <Cabecalho titulo="Agenda">
        {podeEscrever && (
          <Botao onClick={() => novo()} className="inline-flex items-center gap-1">
            <Plus className="h-4 w-4" aria-hidden /> Novo compromisso
          </Botao>
        )}
      </Cabecalho>

      {podeEscrever && iaAtiva && ligado('ia') && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <form onSubmit={pedirAoAssistente} className="flex gap-2">
            <input
              value={pedido}
              onChange={(e) => setPedido(e.target.value)}
              maxLength={1000}
              placeholder="Ex.: reunião amanhã às 10h"
              aria-label="Marcar falando ou escrevendo"
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-base outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 md:text-sm"
            />
            <Microfone aoFalar={(t) => setPedido(t)} desativado={pensando} />
            <Botao type="submit" disabled={pensando || !pedido.trim()} className="px-4">
              {pensando ? '…' : 'Marcar'}
            </Botao>
          </form>
          {pensando && <p className="mt-3 text-sm text-slate-500">Entendendo o pedido…</p>}
          {resposta && !pensando && <p className="mt-3 whitespace-pre-wrap text-sm text-slate-700">{resposta.replace(/\*\*/g, '')}</p>}
          {propostas.map((p) => (
            <div key={p.id} className="mt-3 rounded-xl border-2 border-marca/30 bg-marca-clara/40 p-4">
              <p className="font-semibold text-slate-900">{p.titulo}</p>
              <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
                {p.detalhes.map((d, j) => (
                  <li key={j}>{d}</li>
                ))}
              </ul>
              {p.situacao === 'confirmada' && <p className="mt-3 text-sm font-semibold text-green-700">✓ Feito</p>}
              {p.situacao === 'descartada' && <p className="mt-3 text-sm text-slate-500">Descartado</p>}
              {p.situacao === 'erro' && <p className="mt-3 text-sm text-red-700">{p.erro}</p>}
              {(!p.situacao || p.situacao === 'erro') && (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:flex">
                  <Botao onClick={() => confirmar(p)} className="py-3 sm:py-2">
                    Confirmar
                  </Botao>
                  <Botao variante="secundario" onClick={() => setPropostas((ps) => ps.map((x) => (x.id === p.id ? { ...x, situacao: 'descartada' } : x)))} className="py-3 sm:py-2">
                    Descartar
                  </Botao>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Botao variante="secundario" onClick={() => setInicio(somarDias(inicio, -DIAS))} aria-label="Semana anterior" className="px-3">
            <ChevronLeft className="h-4 w-4" />
          </Botao>
          <Botao variante="secundario" onClick={() => setInicio(hoje)} disabled={inicio === hoje}>
            Hoje
          </Botao>
          <Botao variante="secundario" onClick={() => setInicio(somarDias(inicio, DIAS))} aria-label="Próxima semana" className="px-3">
            <ChevronRight className="h-4 w-4" />
          </Botao>
        </div>
        <span className="text-sm font-medium text-slate-700">
          {diaCurto(inicio)} a {diaCurto(fim)}
        </span>
        <div className="ml-auto">
          <Caixa marcado={soMeus} onChange={setSoMeus} rotulo="Só os meus" />
        </div>
      </div>

      {erro && !editando && <Aviso>{erro}</Aviso>}
      {!lista ? (
        <p className="text-sm text-slate-500">Carregando…</p>
      ) : (
        <div className="space-y-4">
          {dias.map((d) => {
            const doDia = lista.filter((c) => c.data === d);
            return (
              <section key={d}>
                <div className="mb-1.5 flex items-center justify-between">
                  <h2 className={`text-sm font-semibold ${d === hoje ? 'text-marca' : 'text-slate-600'}`}>
                    {d === hoje ? `Hoje · ${diaLongo(d).toLowerCase()}` : d === somarDias(hoje, 1) ? `Amanhã · ${diaLongo(d).toLowerCase()}` : diaLongo(d)}
                  </h2>
                  {podeEscrever && (
                    <button onClick={() => novo(d)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-marca" aria-label={`Marcar em ${diaLongo(d)}`}>
                      <Plus className="h-4 w-4" />
                    </button>
                  )}
                </div>
                {doDia.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2 text-sm text-slate-400">Nada marcado</p>
                ) : (
                  <ul className="space-y-2">
                    {doDia.map((c) => (
                      <li key={c.id}>
                        <button
                          onClick={() => abrir(c)}
                          className={`flex w-full gap-3 rounded-xl border bg-white p-3 text-left shadow-sm transition hover:border-marca ${
                            destaque === c.id ? 'border-marca ring-2 ring-marca' : 'border-slate-200'
                          } ${c.status === 'CONCLUIDO' ? 'opacity-60' : ''}`}
                        >
                          <div className="w-14 shrink-0 text-sm font-semibold text-marca">
                            {c.diaInteiro ? (
                              'Dia todo'
                            ) : (
                              <>
                                {c.horaInicio}
                                <span className="block text-xs font-normal text-slate-400">{c.horaFim}</span>
                              </>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className={`font-semibold text-slate-900 ${c.status === 'CONCLUIDO' ? 'line-through' : ''}`}>{c.titulo}</p>
                            <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <User className="h-3 w-3" aria-hidden /> {c.responsavel}
                              </span>
                              {c.pessoa && <span>Com: {c.pessoa}</span>}
                              {c.local && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3 w-3" aria-hidden /> {c.local}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                              {c.status === 'CONCLUIDO' && <Selo texto="Concluído" cor="verde" />}
                              {!comWhatsapp ? null : c.avisoErro ? (
                                <span className="inline-flex items-center gap-1 text-red-700">
                                  <CircleAlert className="h-3 w-3" aria-hidden /> {c.avisoErro}
                                </span>
                              ) : c.avisoEnviadoEm ? (
                                <span className="inline-flex items-center gap-1 text-green-700">
                                  <Bell className="h-3 w-3" aria-hidden /> Aviso enviado no WhatsApp
                                </span>
                              ) : c.avisoMinutos === null ? (
                                <span className="inline-flex items-center gap-1 text-slate-400">
                                  <BellOff className="h-3 w-3" aria-hidden /> Sem aviso
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-slate-500">
                                  <Bell className="h-3 w-3" aria-hidden /> Aviso no WhatsApp: {textoAviso(c.avisoMinutos).toLowerCase()}
                                  {c.avisoMinutos ? ' antes' : ''}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}

      {editando && (
        <Dialogo titulo={editando.id ? 'Compromisso' : 'Novo compromisso'} aoFechar={() => setEditando(null)}>
          <form onSubmit={salvar} className="space-y-3">
            <fieldset disabled={!podeEscrever || editando.status === 'CANCELADO'} className="space-y-3">
              <Campo rotulo="Assunto" value={editando.titulo} onChange={(e) => set('titulo', e.target.value)} erro={campos.titulo} placeholder="Reunião, visita, ligação…" autoFocus={!editando.id} />
              <div className="grid grid-cols-2 gap-3">
                <Campo rotulo="Dia" type="date" value={editando.data} onChange={(e) => set('data', e.target.value)} erro={campos.data} className="col-span-2 sm:col-span-1" />
                <div className="col-span-2 flex items-end pb-2 sm:col-span-1">
                  <Caixa marcado={editando.diaInteiro} onChange={(v) => set('diaInteiro', v)} rotulo="Dia inteiro (sem hora)" />
                </div>
                {!editando.diaInteiro && (
                  <>
                    <Campo rotulo="Começa" type="time" value={editando.horaInicio} onChange={(e) => set('horaInicio', e.target.value)} erro={campos.horaInicio} />
                    <Campo rotulo="Termina" type="time" value={editando.horaFim} onChange={(e) => set('horaFim', e.target.value)} erro={campos.horaFim} placeholder="1 hora" />
                  </>
                )}
              </div>
              <Selecao rotulo="Quem vai" value={editando.responsavelId} onChange={(e) => set('responsavelId', e.target.value)}>
                {responsaveis.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nome}
                    {r.id === sessao?.usuario.id ? ' (eu)' : ''}
                  </option>
                ))}
              </Selecao>
              {comWhatsapp && (
              <Selecao rotulo="Aviso no WhatsApp" value={editando.aviso} onChange={(e) => set('aviso', e.target.value)}>
                {AVISOS.map((a) => (
                  <option key={a.v} value={a.v}>
                    {a.r}
                  </option>
                ))}
              </Selecao>
              )}
              {comWhatsapp && editando.aviso !== '' && respEscolhido && !respEscolhido.temWhatsapp && (
                <p className="text-xs text-amber-700">{respEscolhido.nome} não tem WhatsApp no cadastro de usuários: o aviso não vai chegar.</p>
              )}
              <EscolherCliente valor={editando.pessoaId} aoEscolher={(p) => set('pessoaId', p?.id ?? '')} rotulo="Cliente (opcional)" />
              <Campo rotulo="Local" value={editando.local} onChange={(e) => set('local', e.target.value)} placeholder="Endereço, online, no escritório…" />
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-slate-700">Observações</span>
                <textarea
                  value={editando.descricao}
                  onChange={(e) => set('descricao', e.target.value)}
                  rows={2}
                  maxLength={4000}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20"
                />
              </label>
            </fieldset>
            {erro && <Aviso>{erro}</Aviso>}
            {editando.status === 'CANCELADO' && <Aviso fixo>Este compromisso foi desmarcado.</Aviso>}
            {podeEscrever && editando.status !== 'CANCELADO' && (
              <BarraSalvar embutida>
                {editando.id && editando.status === 'AGENDADO' && (
                  <Botao type="button" variante="secundario" onClick={() => mudarStatus('concluir')} disabled={ocupado}>
                    Concluir
                  </Botao>
                )}
                {editando.id && (
                  <Botao type="button" variante="perigo" onClick={() => mudarStatus('cancelar')} disabled={ocupado}>
                    Desmarcar
                  </Botao>
                )}
                <Botao disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</Botao>
              </BarraSalvar>
            )}
          </form>
        </Dialogo>
      )}
    </div>
  );
}
