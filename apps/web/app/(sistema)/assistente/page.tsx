'use client';

import { FormEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { Microfone } from '@/components/Microfone';
import { Aviso, Botao } from '@/components/ui';
import { BarraIa, Situacao } from '@/components/BarraIa';
import { api, ErroApi } from '@/lib/api';

interface Proposta {
  id: string;
  tipo: 'BAIXA' | 'CONTA_PAGAR' | 'DESPESA' | 'ENVIAR_BOLETO' | 'COMPROMISSO' | 'REMARCAR' | 'DESMARCAR';
  titulo: string;
  detalhes: string[];
  requisicao: { metodo: 'POST'; caminho: string; corpo: Record<string, unknown> };
  /** Estado na tela: o que o usuário fez com a proposta. */
  situacao?: 'confirmada' | 'descartada' | 'erro';
  erro?: string;
}
interface Mensagem {
  papel: 'usuario' | 'assistente';
  texto: string;
  propostas?: Proposta[];
  consultas?: string[];
}

const CHAVE = 'erp-nextan-assistente';
const SUGESTOES = ['Como está meu caixa este mês?', 'Quem está me devendo?', 'Quais contas vencem nesta semana?', 'Quantas OS estão em aberto?', 'Marque uma reunião amanhã às 10h', 'O que tenho na agenda amanhã?'];

/** Mostra **negrito** e quebras de linha sem interpretar HTML vindo da resposta. */
function Texto({ texto }: { texto: string }) {
  return (
    <>
      {texto.split('\n').map((linha, i) => (
        <p key={i} className={linha.trim() ? '' : 'h-2'}>
          {linha.split(/(\*\*[^*]+\*\*)/g).map((parte, j): ReactNode =>
            parte.startsWith('**') && parte.endsWith('**') ? <strong key={j}>{parte.slice(2, -2)}</strong> : parte,
          )}
        </p>
      ))}
    </>
  );
}

export default function Assistente() {
  const [ativo, setAtivo] = useState<boolean | null>(null);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const [erro, setErro] = useState('');
  const [franquia, setFranquia] = useState<Situacao | null>(null);
  const fim = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ ativo: boolean }>('/assistente/status')
      .then((s) => setAtivo(s.ativo))
      .catch(() => setAtivo(false));
    lerFranquia();
    try {
      const salvo = sessionStorage.getItem(CHAVE);
      if (salvo) setMensagens(JSON.parse(salvo));
    } catch {}
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(CHAVE, JSON.stringify(mensagens));
    } catch {}
    fim.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [mensagens, pensando]);

  /** Quanto da franquia de IA do mês já foi usado (a linha some quando a empresa não tem limite). */
  function lerFranquia() {
    api<Situacao>('/uso-ia/situacao')
      .then(setFranquia)
      .catch(() => {});
  }

  async function enviar(pergunta: string) {
    const t = pergunta.trim();
    if (!t || pensando) return;
    const conversa: Mensagem[] = [...mensagens, { papel: 'usuario', texto: t }];
    setMensagens(conversa);
    setTexto('');
    setErro('');
    setPensando(true);
    try {
      const r = await api<{ resposta: string; propostas: Proposta[]; consultas: string[] }>('/assistente/conversar', {
        metodo: 'POST',
        corpo: { mensagens: conversa.slice(-40).map((m) => ({ papel: m.papel, texto: m.texto })) },
      });
      setMensagens([...conversa, { papel: 'assistente', texto: r.resposta, propostas: r.propostas, consultas: r.consultas }]);
    } catch (e) {
      setErro(e instanceof ErroApi ? e.message : 'Não foi possível falar com o assistente.');
      setMensagens(mensagens);
      setTexto(t);
    } finally {
      setPensando(false);
      lerFranquia();
    }
  }

  function atualizarProposta(id: string, mudanca: Partial<Proposta>) {
    setMensagens((ms) => ms.map((m) => (m.propostas ? { ...m, propostas: m.propostas.map((p) => (p.id === id ? { ...p, ...mudanca } : p)) } : m)));
  }

  async function confirmar(p: Proposta) {
    try {
      await api(p.requisicao.caminho, { metodo: p.requisicao.metodo, corpo: p.requisicao.corpo });
      atualizarProposta(p.id, { situacao: 'confirmada', erro: undefined });
    } catch (e) {
      atualizarProposta(p.id, { situacao: 'erro', erro: e instanceof ErroApi ? e.message : 'Não foi possível gravar.' });
    }
  }

  function enviarForm(e: FormEvent) {
    e.preventDefault();
    enviar(texto);
  }

  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col pb-24 md:pb-28">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Assistente</h1>
          <p className="text-sm text-slate-500">Pergunte ou fale (🎤) sobre clientes, cobranças, contas, OS, pedidos e agenda. Nada é gravado sem você confirmar.</p>
        </div>
        {mensagens.length > 0 && (
          <Botao variante="secundario" onClick={() => setMensagens([])} disabled={pensando}>
            Nova conversa
          </Botao>
        )}
      </div>

      {ativo && franquia && (
        <div className="mb-4">
          <BarraIa situacao={franquia} />
        </div>
      )}

      {ativo === false && (
        <Aviso fixo>O assistente ainda não está ligado. Escolha a IA em Configurações › Integrações › Inteligência artificial.</Aviso>
      )}

      <div className="flex-1 space-y-4">
        {mensagens.length === 0 && ativo && (
          <div className="grid gap-2 sm:grid-cols-2">
            {SUGESTOES.map((s) => (
              <button key={s} onClick={() => enviar(s)} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-left text-sm text-slate-700 hover:border-marca hover:text-marca">
                {s}
              </button>
            ))}
          </div>
        )}

        {mensagens.map((m, i) =>
          m.papel === 'usuario' ? (
            <div key={i} className="flex justify-end">
              <div className="fundo-marca max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm px-4 py-2 text-white">{m.texto}</div>
            </div>
          ) : (
            <div key={i} className="max-w-[95%] space-y-3 md:max-w-[80%]">
              <div className="space-y-1 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3 text-slate-800">
                <Texto texto={m.texto} />
                {!!m.consultas?.length && <p className="pt-2 text-xs text-slate-400">Consultei: {m.consultas.join(', ')}</p>}
              </div>
              {m.propostas?.map((p) => (
                <div key={p.id} className="rounded-xl border-2 border-marca/30 bg-marca-clara/40 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-marca">Ação para confirmar</p>
                  <p className="mt-1 font-semibold text-slate-900">{p.titulo}</p>
                  <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
                    {p.detalhes.map((d, j) => (
                      <li key={j}>{d}</li>
                    ))}
                  </ul>
                  {p.situacao === 'confirmada' && <p className="mt-3 text-sm font-semibold text-green-700">✓ Feito</p>}
                  {p.situacao === 'descartada' && <p className="mt-3 text-sm text-slate-500">Descartada</p>}
                  {p.situacao === 'erro' && <p className="mt-3 text-sm text-red-700">{p.erro}</p>}
                  {(!p.situacao || p.situacao === 'erro') && (
                    <div className="mt-3 grid grid-cols-2 gap-2 sm:flex">
                      <Botao onClick={() => confirmar(p)} className="py-3 sm:py-2">
                        Confirmar
                      </Botao>
                      <Botao variante="secundario" onClick={() => atualizarProposta(p.id, { situacao: 'descartada' })} className="py-3 sm:py-2">
                        Descartar
                      </Botao>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ),
        )}

        {pensando && (
          <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500">
            <span className="h-2 w-2 animate-pulse rounded-full bg-marca" /> Consultando o ERP…
          </div>
        )}
        {erro && <Aviso>{erro}</Aviso>}
        <div ref={fim} className="scroll-mb-28" />
      </div>

      {/* Caixa de pergunta fixa no rodapé, no celular e no computador. */}
      <form onSubmit={enviarForm} className="fixed inset-x-0 bottom-0 z-10 border-t border-slate-200 bg-white p-3 md:left-[var(--menu)] md:px-8">
        <div className="mx-auto flex max-w-6xl gap-2">
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                enviar(texto);
              }
            }}
            rows={1}
            maxLength={4000}
            disabled={!ativo}
            placeholder={ativo ? 'Pergunte algo…' : 'Assistente desligado'}
            className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 md:text-sm"
          />
          <Microfone aoFalar={(t) => setTexto(t)} desativado={!ativo || pensando} />
          <Botao type="submit" disabled={!ativo || pensando || !texto.trim()} className="px-5">
            Enviar
          </Botao>
        </div>
      </form>
    </div>
  );
}
