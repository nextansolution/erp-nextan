'use client';

import { useCallback, useEffect, useState } from 'react';
import { Aviso, Botao, Campo, Selo } from '@/components/ui';
import { api, lerSessao } from '@/lib/api';

/** Avisa o pop-up global que mensagens foram lidas/respondidas. */
export const EVENTO_MENSAGENS = 'erp-mensagens-mudaram';

const quando = (d: string) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const SITUACAO: Record<string, { texto: string; cor: 'verde' | 'vermelho' | 'cinza' | 'azul' }> = {
  ENVIADA: { texto: 'enviado', cor: 'verde' },
  ERRO: { texto: 'falhou', cor: 'vermelho' },
  SEM_DESTINATARIO: { texto: 'sem e-mail', cor: 'vermelho' },
  PENDENTE: { texto: 'enviando', cor: 'cinza' },
  RECEBIDA: { texto: 'recebido', cor: 'azul' },
};

/**
 * Histórico de e-mails com o cliente (boletos enviados, respostas recebidas e
 * respostas dadas pelo ERP), com caixa para responder.
 */
export function Conversa({ pessoaId, lancamentoId, titulo = 'E-mails com o cliente' }: { pessoaId?: string; lancamentoId?: string; titulo?: string }) {
  const [lista, setLista] = useState<any[]>([]);
  const [aberta, setAberta] = useState<string | null>(null);
  const [respondendo, setRespondendo] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [novo, setNovo] = useState<{ assunto: string; texto: string } | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const podeEscrever = lerSessao()?.usuario.perfil !== 'LEITURA';
  const filtro = pessoaId ? `pessoaId=${pessoaId}` : `lancamentoId=${lancamentoId}`;

  const carregar = useCallback(() => api(`/mensagens?${filtro}`).then(setLista), [filtro]);
  useEffect(() => {
    carregar();
    // Chegou resposta nova enquanto a tela está aberta: atualiza.
    const f = () => carregar();
    window.addEventListener(EVENTO_MENSAGENS, f);
    return () => window.removeEventListener(EVENTO_MENSAGENS, f);
  }, [carregar]);

  // Abrir uma mensagem recebida marca como lida (some do aviso).
  async function abrir(m: any) {
    setAberta(aberta === m.id ? null : m.id);
    if (m.direcao === 'ENTRADA' && !m.lidaEm) {
      await api(`/mensagens/${m.id}/lida`, { metodo: 'POST' });
      window.dispatchEvent(new Event(EVENTO_MENSAGENS));
    }
  }

  async function enviar(fn: () => Promise<any>, sucesso: string) {
    setOcupado(true);
    setAviso(null);
    try {
      const r = await fn();
      setAviso(r?.status === 'ERRO' ? { tipo: 'erro', texto: `O servidor de e-mail recusou: ${r.erro}` } : { tipo: 'ok', texto: sucesso });
      setTexto('');
      setRespondendo(null);
      setNovo(null);
      await carregar();
      window.dispatchEvent(new Event(EVENTO_MENSAGENS));
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section id="mensagens" className="space-y-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">{titulo}</h2>
        <div className="flex gap-2">
          <Botao variante="secundario" className="!px-3 !py-1 text-xs" onClick={() => api('/email/sincronizar', { metodo: 'POST' }).then(carregar)}>
            Verificar novos
          </Botao>
          {pessoaId && podeEscrever && !novo && (
            <Botao className="!px-3 !py-1 text-xs" onClick={() => setNovo({ assunto: '', texto: '' })}>
              Novo e-mail
            </Botao>
          )}
        </div>
      </div>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}

      {novo && (
        <div className="space-y-2 rounded-lg border border-slate-200 p-3">
          <Campo rotulo="Assunto" value={novo.assunto} onChange={(e) => setNovo({ ...novo, assunto: e.target.value })} />
          <textarea className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" rows={5} placeholder="Mensagem" value={novo.texto} onChange={(e) => setNovo({ ...novo, texto: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Botao variante="secundario" onClick={() => setNovo(null)}>
              Cancelar
            </Botao>
            <Botao disabled={ocupado || !novo.assunto.trim() || !novo.texto.trim()} onClick={() => enviar(() => api('/mensagens', { metodo: 'POST', corpo: { pessoaId, ...novo } }), 'E-mail enviado.')}>
              {ocupado ? 'Enviando…' : 'Enviar'}
            </Botao>
          </div>
        </div>
      )}

      {!lista.length && <p className="text-sm text-slate-500">Nenhum e-mail ainda.</p>}
      <ul className="divide-y divide-slate-100">
        {lista.map((m) => {
          const entrada = m.direcao === 'ENTRADA';
          const naoLida = entrada && !m.lidaEm;
          const s = SITUACAO[m.status] ?? { texto: m.status, cor: 'cinza' as const };
          return (
            <li key={m.id} className={`py-3 ${naoLida ? 'bg-marca-clara/40 -mx-3 rounded-lg px-3' : ''}`}>
              <button type="button" className="flex w-full flex-wrap items-center gap-2 text-left text-sm" onClick={() => abrir(m)}>
                <span className={`text-lg ${entrada ? 'text-marca' : 'text-slate-400'}`} title={entrada ? 'Recebido' : 'Enviado'}>
                  {entrada ? '↙' : '↗'}
                </span>
                <span className={`flex-1 truncate ${naoLida ? 'font-semibold' : ''}`}>{m.assunto}</span>
                <Selo texto={s.texto} cor={s.cor} />
                <span className="text-xs text-slate-500">{quando(m.criadoEm)}</span>
              </button>
              <div className="ml-7 text-xs text-slate-500">
                {entrada ? `De: ${m.de}` : `Para: ${m.para ?? '—'}${m.autor ? ` · por ${m.autor}` : ' · automático'}`}
                {m.erro && <span className="ml-2 text-red-700">{m.erro}</span>}
              </div>
              {aberta === m.id && (
                <div className="ml-7 mt-2 space-y-2">
                  <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 font-sans text-sm text-slate-800">{m.texto}</pre>
                  {entrada && podeEscrever && respondendo !== m.id && (
                    <Botao className="!px-3 !py-1 text-xs" onClick={() => setRespondendo(m.id)}>
                      Responder
                    </Botao>
                  )}
                </div>
              )}
              {respondendo === m.id && (
                <div className="ml-7 mt-2 space-y-2">
                  <textarea autoFocus className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" rows={4} placeholder="Sua resposta" value={texto} onChange={(e) => setTexto(e.target.value)} />
                  <div className="flex justify-end gap-2">
                    <Botao variante="secundario" onClick={() => setRespondendo(null)}>
                      Cancelar
                    </Botao>
                    <Botao disabled={ocupado || !texto.trim()} onClick={() => enviar(() => api(`/mensagens/${m.id}/responder`, { metodo: 'POST', corpo: { texto } }), 'Resposta enviada.')}>
                      {ocupado ? 'Enviando…' : 'Enviar resposta'}
                    </Botao>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
