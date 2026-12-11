'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Aviso, Cabecalho, Paginacao, Selo } from '@/components/ui';
import { api } from '@/lib/api';

const SITUACOES: [string, string][] = [
  ['', 'Todos'],
  ['ABERTA', 'Abertos pelo cliente'],
  ['ENVIADA', 'Enviados, ainda não abertos'],
  ['ERRO', 'Com problema (falhou ou voltou)'],
  ['SEM_DESTINATARIO', 'Cliente sem e-mail'],
];

const quando = (d: string) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Situação do e-mail em palavras simples, com a cor do selo. */
function situacao(m: any): { texto: string; cor: 'verde' | 'vermelho' | 'cinza' | 'azul'; detalhe?: string } {
  if (m.status === 'DEVOLVIDA') return { texto: 'Voltou', cor: 'vermelho', detalhe: m.erro };
  if (m.status === 'ERRO') return { texto: 'Não saiu', cor: 'vermelho', detalhe: m.erro };
  if (m.status === 'SEM_DESTINATARIO') return { texto: 'Cliente sem e-mail', cor: 'cinza' };
  if (m.status === 'PENDENTE') return { texto: 'Enviando', cor: 'cinza' };
  if (m.leituraConfirmadaEm) return { texto: 'Leitura confirmada', cor: 'verde', detalhe: `Confirmou em ${quando(m.leituraConfirmadaEm)}` };
  if (m.abertaEm) return { texto: 'Aberto', cor: 'verde', detalhe: `Aberto em ${quando(m.abertaEm)}${m.aberturas > 1 ? ` (${m.aberturas} vezes)` : ''}` };
  return { texto: 'Enviado', cor: 'azul', detalhe: m.rastreado ? 'Ainda não abriu (ou o programa dele bloqueia imagens)' : undefined };
}

/** Log dos e-mails que o ERP mandou: para quem, por quem, se saiu, se voltou e se o cliente abriu. */
export default function EmailsEnviados() {
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('');
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState<{ total: number; porPagina: number; itens: any[] } | null>(null);
  const [erro, setErro] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      const q = new URLSearchParams({ pagina: String(pagina), ...(busca.trim() ? { busca: busca.trim() } : {}), ...(filtro ? { situacao: filtro } : {}) });
      api(`/mensagens/enviadas?${q}`)
        .then(setDados)
        .catch((e) => setErro(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [busca, filtro, pagina]);

  return (
    <>
      <Cabecalho titulo="E-mails enviados" />
      <Aviso>{erro}</Aviso>
      <p className="mb-4 text-sm text-slate-600">
        Tudo o que o ERP mandou por e-mail: OS, boletos, e-mails avulsos e respostas. <b>Aberto</b> aparece quando o programa de e-mail do cliente carrega as imagens;
        alguns (como o Outlook) bloqueiam imagens até a pessoa liberar, então "Enviado" não quer dizer que ele não leu. <b>Voltou</b> é quando o servidor do cliente recusou
        (endereço não existe, caixa cheia).
      </p>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <input
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setPagina(1);
          }}
          placeholder="Buscar por cliente, e-mail ou assunto"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-marca focus:ring-2 focus:ring-marca/20 sm:max-w-sm"
        />
        <select
          value={filtro}
          onChange={(e) => {
            setFiltro(e.target.value);
            setPagina(1);
          }}
          aria-label="Situação"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          {SITUACOES.map(([v, r]) => (
            <option key={v} value={v}>
              {r}
            </option>
          ))}
        </select>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Quando</th>
              <th className="p-3">Cliente</th>
              <th className="p-3">Assunto</th>
              <th className="p-3">Para</th>
              <th className="p-3">Enviado por</th>
              <th className="p-3">Situação</th>
            </tr>
          </thead>
          <tbody>
            {dados?.itens.map((m) => {
              const s = situacao(m);
              return (
                <tr key={m.id} className="border-t align-top">
                  <td className="whitespace-nowrap p-3">{quando(m.criadoEm)}</td>
                  <td className="p-3">
                    <Link href={`/pessoas/${m.pessoa.id}`} className="text-marca underline">
                      {m.pessoa.nomeFantasia || m.pessoa.nome}
                    </Link>
                  </td>
                  <td className="p-3">
                    {m.assunto}
                    {m.respostas > 0 && <span className="ml-2 text-xs text-slate-500">({m.respostas} resposta{m.respostas > 1 ? 's' : ''})</span>}
                  </td>
                  <td className="break-all p-3 text-slate-600">{m.para || '—'}</td>
                  <td className="p-3 text-slate-600">
                    {m.autor ?? 'Automático'}
                    <div className="break-all text-xs text-slate-400">{m.de}</div>
                  </td>
                  <td className="p-3">
                    <Selo texto={s.texto} cor={s.cor} />
                    {s.detalhe && <div className="mt-1 max-w-xs break-words text-xs text-slate-500">{s.detalhe}</div>}
                  </td>
                </tr>
              );
            })}
            {dados && !dados.itens.length && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-slate-500">
                  Nenhum e-mail encontrado.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {dados && <Paginacao pagina={pagina} total={dados.total} porPagina={dados.porPagina} ir={setPagina} />}
    </>
  );
}
