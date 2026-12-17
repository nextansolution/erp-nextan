'use client';

import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, FileSpreadsheet, FileUp, MinusCircle, Sparkles, Undo2, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BarraSalvar } from '@/components/BarraSalvar';
import { Dialogo } from '@/components/Dialogo';
import { Aviso, Botao, Caixa, Cabecalho, Selecao, Selo } from '@/components/ui';
import { api, lerSessao } from '@/lib/api';

type Acao = 'NOVO' | 'EXISTE' | 'COMPLETAR' | 'ERRO' | 'FORA';
type Linha = { chave: string; ref: string; titulo: string; acao: Acao; mensagens: string[] };
type Etapa = { id: string; nome: string; novos: number; existentes: number; completar: number; erros: number; avisos: number; fora: number; depois: boolean; linhas: Linha[] };
type Campo = { id: string; rotulo: string; obrigatorio: boolean; dica: string | null };
type Resumo = Record<string, { novos: number; existentes: number; erros: number }>;
type Importacao = {
  id: string;
  origem: 'PLANILHA' | 'VHSYS';
  sistema: string | null;
  arquivo: string;
  status: 'ANALISADA' | 'IMPORTADA' | 'DESFEITA';
  tipo: string | null;
  tipoItem: string | null;
  mapeadoPor: 'IA' | 'AUTOMATICO' | 'MANUAL' | null;
  notaIa: string | null;
  resumo: Resumo | null;
  arquivos?: { nome: string; linhas: number }[];
  planilha: { cabecalho: string[]; amostra: string[][]; totalLinhas: number; mapeamento: (string | null)[]; campos: Campo[]; faltando: string[] } | null;
  previa: { etapas: Etapa[]; ignorados: { arquivo: string; motivo: string }[] } | null;
};
type Historico = { id: string; origem: string; sistema: string | null; arquivo: string; status: string; resumo: Resumo | null; criadoEm: string; importadaEm: string | null; desfeitaEm: string | null };

const TIPOS = [
  { id: '', nome: 'Descobrir sozinho' },
  { id: 'PESSOAS', nome: 'Clientes e fornecedores' },
  { id: 'ITENS', nome: 'Produtos e serviços' },
  { id: 'RECEBER', nome: 'Contas a receber' },
  { id: 'PAGAR', nome: 'Contas a pagar' },
];
const SISTEMAS = ['VHSYS', 'Omie', 'Bling', 'Conta Azul', 'Tiny', 'Granatum', 'Nibo', 'Excel / planilha própria', 'Outro'];
const NOMES_ETAPAS: Record<string, string> = { contas: 'Contas bancárias', pessoas: 'Clientes e fornecedores', produtos: 'Produtos', servicos: 'Serviços', contratos: 'Contratos', os: 'Ordens de serviço', pedidos: 'Pedidos', receber: 'Contas a receber', pagar: 'Contas a pagar' };
const MAX_MB = 25;

const dataHora = (d: string) => new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function lerBase64(arquivo: File): Promise<string> {
  return new Promise((ok, erro) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => erro(new Error('Não foi possível ler o arquivo.'));
    r.readAsDataURL(arquivo);
  });
}

function totalResumo(r: Resumo | null) {
  if (!r) return 0;
  return Object.values(r).reduce((s, e) => s + e.novos, 0);
}

/** Uma etapa da prévia: os números e, ao abrir, a lista linha a linha (problemas primeiro). */
function CartaoEtapa({ e, marcar, ocupado, porPartes }: { e: Etapa; marcar: (chaves: string[], incluir: boolean) => void; ocupado: boolean; porPartes: boolean }) {
  const [aberto, setAberto] = useState(e.erros > 0 && !e.depois);
  const [so, setSo] = useState<'atencao' | 'todos' | 'fora'>(e.erros + e.avisos > 0 ? 'atencao' : 'todos');
  const linhas =
    so === 'atencao' ? e.linhas.filter((l) => l.acao === 'ERRO' || (l.acao === 'NOVO' && l.mensagens.length) || l.acao === 'COMPLETAR') : so === 'fora' ? e.linhas.filter((l) => l.acao === 'FORA') : e.linhas;
  const [limite, setLimite] = useState(50);
  return (
    <div className={`rounded-xl border bg-white ${e.depois ? 'border-dashed border-slate-300' : 'border-slate-200'}`}>
      <div className="flex items-stretch">
      {porPartes && (
        <label className="flex shrink-0 items-center border-r border-slate-100 px-3" title="Importar esta etapa agora">
          <input
            type="checkbox"
            aria-label={`Importar ${e.nome} agora`}
            checked={!e.depois}
            disabled={ocupado}
            onChange={(ev) => marcar([`etapa:${e.id}`], ev.target.checked)}
            className="h-5 w-5 accent-marca"
          />
        </label>
      )}
      <button type="button" onClick={() => setAberto(!aberto)} className={`flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left ${e.depois ? 'opacity-60' : ''}`}>
        {aberto ? <ChevronDown className="h-4 w-4 text-slate-400" /> : <ChevronRight className="h-4 w-4 text-slate-400" />}
        <span className="mr-auto font-semibold">{e.nome}</span>
        {e.depois && <Selo texto="fica para depois" />}
        {e.novos > 0 && <Selo cor="verde" texto={`${e.novos} entram`} />}
        {e.completar > 0 && <Selo cor="azul" texto={`${e.completar} completados`} />}
        {e.existentes > 0 && <Selo texto={`${e.existentes} já existem`} />}
        {e.avisos > 0 && <Selo cor="amarelo" texto={`${e.avisos} com aviso`} />}
        {e.erros > 0 && <Selo cor="vermelho" texto={`${e.erros} com erro (ficam de fora)`} />}
        {e.fora > 0 && !e.depois && <Selo texto={`${e.fora} desmarcadas`} />}
      </button>
      </div>
      {aberto && (
        <div className="border-t border-slate-100 px-4 py-3">
          <div className="mb-2 flex gap-2 text-sm">
            <button type="button" onClick={() => setSo('atencao')} className={`rounded-full px-3 py-1 ${so === 'atencao' ? 'fundo-marca text-white' : 'bg-slate-100'}`}>
              Precisam de atenção
            </button>
            <button type="button" onClick={() => setSo('todos')} className={`rounded-full px-3 py-1 ${so === 'todos' ? 'fundo-marca text-white' : 'bg-slate-100'}`}>
              Todos
            </button>
            {e.fora > 0 && (
              <button type="button" onClick={() => setSo('fora')} className={`rounded-full px-3 py-1 ${so === 'fora' ? 'fundo-marca text-white' : 'bg-slate-100'}`}>
                Desmarcadas
              </button>
            )}
          </div>
          <p className="mb-1 text-xs text-slate-500">Tire a marca da caixinha para deixar a linha de fora. Desmarcar um cliente tira também as contas, OS e contratos dele.</p>
          {!linhas.length && <p className="py-2 text-sm text-slate-500">Nada que precise de atenção aqui.</p>}
          <ul className="divide-y divide-slate-100">
            {linhas.slice(0, limite).map((l, i) => (
              <li key={i} className={`flex gap-2 py-2 text-sm ${l.acao === 'FORA' ? 'opacity-60' : ''}`}>
                {(l.acao === 'NOVO' || l.acao === 'COMPLETAR' || l.acao === 'FORA') && (
                  <input
                    type="checkbox"
                    aria-label={`Importar ${l.titulo}`}
                    checked={l.acao !== 'FORA'}
                    disabled={ocupado}
                    onChange={(ev) => marcar([l.chave], ev.target.checked)}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-marca"
                  />
                )}
                {l.acao === 'FORA' ? (
                  <MinusCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                ) : l.acao === 'ERRO' ? (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                ) : l.acao === 'NOVO' && l.mensagens.length ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                ) : l.acao === 'NOVO' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-300" />
                )}
                <div className="min-w-0">
                  <div className="break-words">{l.titulo}</div>
                  {l.mensagens.map((m, k) => (
                    <div key={k} className={`text-xs ${l.acao === 'ERRO' ? 'text-red-700' : 'text-slate-600'}`}>
                      {m}
                    </div>
                  ))}
                  <div className="text-xs text-slate-400">{l.ref}</div>
                </div>
              </li>
            ))}
          </ul>
          {linhas.length > limite && (
            <Botao variante="secundario" className="mt-2" onClick={() => setLimite(limite + 200)}>
              Mostrar mais ({linhas.length - limite})
            </Botao>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Configurações > Importar dados: traz os dados de outro sistema. Backup do VHSYS (zip) é
 * reconhecido sozinho; planilha de qualquer sistema tem as colunas reconhecidas pela IA.
 * Nada é gravado antes de "Importar", e dá para desfazer depois.
 */
export default function Importar() {
  const [sistema, setSistema] = useState('VHSYS');
  const [tipo, setTipo] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [imp, setImp] = useState<Importacao | null>(null);
  const [completar, setCompletar] = useState(false);
  const [historico, setHistorico] = useState<Historico[]>([]);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [desfazer, setDesfazer] = useState<Historico | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  const carregarHistorico = () => api<Historico[]>('/migracao').then(setHistorico).catch(() => undefined);
  useEffect(() => {
    carregarHistorico();
  }, []);

  async function executar(rotulo: string, fn: () => Promise<void>) {
    setAviso(null);
    setOcupado(rotulo);
    try {
      await fn();
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(null);
    }
  }

  const analisar = () =>
    executar('analisar', async () => {
      if (!arquivo) throw new Error('Escolha o arquivo.');
      if (arquivo.size > MAX_MB * 1024 * 1024) throw new Error(`O arquivo passa de ${MAX_MB} MB. Divida em partes menores.`);
      const conteudo = await lerBase64(arquivo);
      setCompletar(false);
      setImp(await api<Importacao>('/migracao', { metodo: 'POST', corpo: { arquivo: arquivo.name, conteudo, sistema, tipo: tipo || null } }));
    });

  const recarregar = (completarAgora = completar) => executar('previa', async () => setImp(await api<Importacao>(`/migracao/${imp!.id}?completar=${completarAgora}`)));

  const ajustar = (corpo: object) => executar('ajustar', async () => setImp(await api<Importacao>(`/migracao/${imp!.id}`, { metodo: 'PATCH', corpo })));

  const marcar = (chaves: string[], incluir: boolean) =>
    executar('marcar', async () => setImp(await api<Importacao>(`/migracao/${imp!.id}`, { metodo: 'PATCH', corpo: { [incluir ? 'incluir' : 'excluir']: chaves, completar } })));

  const baixarPlanilha = () =>
    executar('planilha', async () => {
      const sessao = lerSessao();
      const r = await fetch(`/api/migracao/${imp!.id}/planilha?completar=${completar}`, { headers: sessao ? { Authorization: `Bearer ${sessao.token}` } : {} });
      if (!r.ok) throw new Error('Não foi possível gerar a planilha. Tente de novo.');
      const nome = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') ?? '')?.[1] ?? 'conferencia.xlsx';
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = nome;
      a.click();
      URL.revokeObjectURL(url);
    });

  const importar = () =>
    executar('importar', async () => {
      const r = await api<{ total: number; continuacao: string | null }>(`/migracao/${imp!.id}/importar`, { metodo: 'POST', corpo: { completar } });
      setConfirmar(false);
      setArquivo(null);
      if (entrada.current) entrada.current.value = '';
      if (r.continuacao) {
        // Importação por partes: já abre o que ficou para depois, para conferir e importar a próxima parte.
        setImp(await api<Importacao>(`/migracao/${r.continuacao}`));
        setAviso({ tipo: 'ok', texto: `Parte importada: ${r.total} registro(s) criados. Confira no ERP; abaixo está o que ficou para depois. Se algo não ficou como esperado, use Desfazer no alto da tela.` });
      } else {
        setImp(null);
        setAviso({ tipo: 'ok', texto: `Importação concluída: ${r.total} registro(s) criados. Se algo não ficou como esperado, use o botão Desfazer no alto da tela.` });
      }
      carregarHistorico();
    });

  const descartar = () =>
    executar('descartar', async () => {
      await api(`/migracao/${imp!.id}/descartar`, { metodo: 'POST' });
      setImp(null);
    });

  const confirmarDesfazer = () =>
    executar('desfazer', async () => {
      const r = await api<{ total: number }>(`/migracao/${desfazer!.id}/desfazer`, { metodo: 'POST' });
      setDesfazer(null);
      setAviso({ tipo: 'ok', texto: `Importação desfeita: ${r.total} registro(s) inativados ou cancelados.` });
      carregarHistorico();
    });

  const ultima = historico.find((h) => h.status === 'IMPORTADA') ?? null;
  const etapas = imp?.previa?.etapas ?? [];
  const totalNovos = etapas.reduce((s, e) => s + e.novos + e.completar, 0);
  const totalErros = etapas.reduce((s, e) => s + e.erros, 0);
  const p = imp?.planilha;

  return (
    <div className="mx-auto max-w-5xl">
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      <Cabecalho titulo="Importar dados" />

      {/* A última importação feita fica sempre no alto, com o Desfazer à vista. */}
      {ultima && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-green-200 bg-green-50 p-4">
          <CheckCircle2 className="h-6 w-6 shrink-0 text-green-600" />
          <div className="mr-auto min-w-0 text-sm">
            <div className="font-semibold text-green-900">Última importação: {ultima.arquivo}</div>
            <div className="text-green-800">
              {dataHora(ultima.importadaEm ?? ultima.criadoEm)} · {totalResumo(ultima.resumo)} registro(s) criados. Não ficou como esperado? Desfaça e importe de novo.
            </div>
          </div>
          <Botao variante="perigo" onClick={() => setDesfazer(ultima)} className="flex w-full items-center justify-center gap-2 md:w-auto">
            <Undo2 className="h-4 w-4" /> Desfazer esta importação
          </Botao>
        </div>
      )}

      {!imp && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 md:p-6">
          <p className="text-sm text-slate-600">
            Traga clientes, produtos, contratos, OS, pedidos e o financeiro do sistema que você usa hoje. O ERP lê o arquivo, mostra o que vai entrar e só grava quando você confirmar.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <Selecao rotulo="De qual sistema vêm os dados?" value={sistema} onChange={(e) => setSistema(e.target.value)}>
              {SISTEMAS.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </Selecao>
            {sistema !== 'VHSYS' && (
              <Selecao rotulo="O que tem na planilha?" value={tipo} onChange={(e) => setTipo(e.target.value)}>
                {TIPOS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nome}
                  </option>
                ))}
              </Selecao>
            )}
          </div>
          <div className="rounded-lg bg-marca-clara/60 p-3 text-sm text-slate-700">
            {sistema === 'VHSYS' ? (
              <>
                No VHSYS, gere o <b>backup</b> e envie o arquivo <b>.zip</b> como ele vem, sem abrir. Entram de uma vez: clientes e fornecedores, produtos, contas bancárias, contratos
                (serviços recorrentes), OS, pedidos, orçamentos, contas a receber e a pagar.
              </>
            ) : (
              <>
                Exporte do seu sistema uma planilha <b>.xlsx</b> ou <b>.csv</b> por assunto (por exemplo, só clientes). A inteligência artificial descobre qual coluna é qual; você confere antes de
                importar.
              </>
            )}
          </div>
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 p-6 text-center hover:border-marca">
            <FileUp className="h-8 w-8 text-marca" />
            <span className="text-sm font-medium">{arquivo ? arquivo.name : 'Toque para escolher o arquivo'}</span>
            <span className="text-xs text-slate-500">.zip (backup), .xlsx ou .csv, até {MAX_MB} MB</span>
            <input ref={entrada} type="file" accept=".zip,.csv,.txt,.xlsx" className="hidden" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
          </label>
          <div className="flex justify-end">
            <Botao onClick={analisar} disabled={!arquivo || !!ocupado} className="w-full md:w-auto">
              {ocupado === 'analisar' ? 'Lendo o arquivo…' : 'Ler o arquivo e mostrar a prévia'}
            </Botao>
          </div>
        </div>
      )}

      {imp && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto font-semibold break-all">{imp.arquivo}</span>
              <Selo cor="azul" texto={imp.origem === 'VHSYS' ? 'Backup do VHSYS' : `Planilha${imp.sistema ? ` · ${imp.sistema}` : ''}`} />
            </div>
            {imp.origem === 'VHSYS' && imp.arquivos && (
              <details className="mt-1 text-xs text-slate-500">
                <summary className="cursor-pointer">{imp.arquivos.length} planilhas reconhecidas</summary>
                <p className="mt-1">{imp.arquivos.map((a) => `${a.nome.split('/').pop()} (${a.linhas})`).join(', ')}</p>
              </details>
            )}
            {imp.notaIa && (
              <p className="mt-2 flex gap-2 text-sm text-slate-700">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-marca" /> {imp.notaIa}
              </p>
            )}
          </div>

          {p && (
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex flex-wrap items-end gap-3">
                <h2 className="mr-auto font-semibold">
                  Colunas da planilha <span className="text-sm font-normal text-slate-500">({p.totalLinhas} linhas)</span>
                </h2>
                <Selecao rotulo="A planilha tem" value={imp.tipo ?? 'PESSOAS'} onChange={(e) => ajustar({ tipo: e.target.value })} className="w-full md:w-56">
                  {TIPOS.filter((t) => t.id).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nome}
                    </option>
                  ))}
                </Selecao>
                {imp.tipo === 'ITENS' && (
                  <Selecao rotulo="Sem coluna de tipo, são" value={imp.tipoItem ?? 'PRODUTO'} onChange={(e) => ajustar({ tipoItem: e.target.value })} className="w-full md:w-44">
                    <option value="PRODUTO">Produtos</option>
                    <option value="SERVICO">Serviços</option>
                  </Selecao>
                )}
              </div>
              <p className="mb-3 text-xs text-slate-500">
                {imp.mapeadoPor === 'IA' ? 'A IA ligou as colunas aos campos do ERP.' : imp.mapeadoPor === 'MANUAL' ? 'Ligação ajustada por você.' : 'Colunas ligadas pelos títulos.'} Confira e mude o que
                estiver errado; "Não importar" deixa a coluna de fora.
              </p>
              <div className="grid gap-2 md:grid-cols-2">
                {p.cabecalho.map((titulo, i) => (
                  <div key={i} className={`rounded-lg border p-3 ${p.mapeamento[i] ? 'border-marca/40 bg-marca-clara/30' : 'border-slate-200'}`}>
                    <div className="text-sm font-medium break-words">{titulo || `Coluna ${i + 1}`}</div>
                    <div className="mb-2 truncate text-xs text-slate-500">{p.amostra.map((l) => l[i]).filter(Boolean).slice(0, 3).join(' · ') || '(vazia)'}</div>
                    <select
                      aria-label={`Campo do ERP para ${titulo}`}
                      value={p.mapeamento[i] ?? ''}
                      onChange={(e) => ajustar({ mapeamento: p.mapeamento.map((m, k) => (k === i ? e.target.value || null : m === e.target.value ? null : m)) })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm"
                    >
                      <option value="">Não importar</option>
                      {p.campos.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.rotulo}
                          {c.obrigatorio ? ' *' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              {p.faltando.length > 0 && <Aviso fixo>Escolha a coluna de: {p.faltando.join(', ')}. Sem isso não dá para importar.</Aviso>}
            </div>
          )}

          {imp.previa && (
            <>
              <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
                <h2 className="mb-1 text-base font-semibold">Prévia: nada foi gravado ainda</h2>
                <p className="text-slate-600">
                  Entram <b>{totalNovos}</b> registro(s).{' '}
                  {totalErros > 0 ? `${totalErros} linha(s) com erro ficam de fora (veja o motivo abaixo).` : 'Nenhuma linha com erro.'} O que já existe no ERP não é alterado nem
                  duplicado.
                </p>
                {imp.origem === 'VHSYS' && etapas.some((e) => e.id === 'contratos') && (
                  <p className="mt-2 text-slate-600">
                    Contratos: o ERP só começa a gerar mensalidades a partir do próximo mês que o VHSYS ainda não gerou, para ninguém ser cobrado duas vezes. Lembre de parar a cobrança no
                    VHSYS.
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Botao variante="secundario" onClick={baixarPlanilha} disabled={!!ocupado} className="flex w-full items-center justify-center gap-2 md:w-auto">
                    <FileSpreadsheet className="h-4 w-4" /> {ocupado === 'planilha' ? 'Gerando…' : 'Baixar planilha para conferir'}
                  </Botao>
                  <span className="text-xs text-slate-500">Abre no Excel: uma aba por etapa, com todos os campos como vão entrar no ERP.</span>
                </div>
                <div className="mt-3">
                  <Caixa
                    marcado={completar}
                    onChange={(v) => {
                      setCompletar(v);
                      recarregar(v);
                    }}
                    rotulo="Nos cadastros que já existem, preencher os campos que estão vazios"
                  />
                </div>
              </div>
              {etapas.length > 1 && (
                <p className="text-sm text-slate-600">
                  <b>Importar por partes:</b> tire a marca das etapas que quer deixar para depois (por exemplo, importe só os clientes, confira no ERP e depois os produtos). O que ficar
                  para depois continua aqui, pronto para a próxima parte. Siga a ordem da lista: clientes antes de contratos, OS e contas.
                </p>
              )}
              <div className="space-y-2">
                {etapas.map((e) => (
                  <CartaoEtapa key={`${e.id}-${completar}-${imp.tipo}-${p?.mapeamento.join()}`} e={{ ...e, nome: NOMES_ETAPAS[e.id] ?? e.nome }} marcar={marcar} ocupado={!!ocupado} porPartes={etapas.length > 1} />
                ))}
              </div>
              {imp.previa.ignorados.length > 0 && <p className="text-xs text-slate-500">Arquivos não importados: {imp.previa.ignorados.map((i) => i.arquivo).join(', ')}.</p>}
            </>
          )}

          <BarraSalvar resumo={imp.previa ? <span className="text-slate-600">{totalNovos} para importar</span> : undefined}>
            <Botao variante="secundario" onClick={descartar} disabled={!!ocupado}>
              Cancelar
            </Botao>
            <Botao onClick={() => setConfirmar(true)} disabled={!imp.previa || totalNovos === 0 || !!ocupado}>
              {ocupado === 'previa' || ocupado === 'ajustar' || ocupado === 'marcar' ? 'Atualizando…' : 'Importar'}
            </Botao>
          </BarraSalvar>
        </div>
      )}

      {confirmar && imp && (
        <Dialogo titulo="Importar agora?" aoFechar={() => setConfirmar(false)}>
          <p className="mb-2 text-sm text-slate-600">
            Vão entrar {totalNovos} registro(s) no ERP{totalErros ? `; ${totalErros} linha(s) com erro ficam de fora` : ''}. Tudo entra de uma vez: se algo falhar no meio, nada é gravado.
          </p>
          <p className="mb-4 text-sm text-slate-600">Depois, se precisar, o histórico tem o botão Desfazer.</p>
          <div className="flex justify-end gap-2">
            <Botao variante="secundario" onClick={() => setConfirmar(false)}>
              Voltar
            </Botao>
            <Botao onClick={importar} disabled={!!ocupado}>
              {ocupado === 'importar' ? 'Importando…' : 'Importar'}
            </Botao>
          </div>
        </Dialogo>
      )}

      {desfazer && (
        <Dialogo titulo="Desfazer importação?" aoFechar={() => setDesfazer(null)}>
          <p className="mb-4 text-sm text-slate-600">
            Nada é apagado: os clientes, produtos e contas bancárias criados por esta importação ficam inativos, os contratos encerrados, as OS vão para a lixeira e os pedidos e contas
            a receber/pagar são cancelados. O que já existia antes não muda.
          </p>
          <div className="flex justify-end gap-2">
            <Botao variante="secundario" onClick={() => setDesfazer(null)}>
              Voltar
            </Botao>
            <Botao variante="perigo" onClick={confirmarDesfazer} disabled={!!ocupado}>
              {ocupado === 'desfazer' ? 'Desfazendo…' : 'Desfazer'}
            </Botao>
          </div>
        </Dialogo>
      )}

      {historico.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-2 font-semibold">Histórico</h2>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {historico.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                <div className="mr-auto min-w-0">
                  <div className="font-medium break-all">{h.arquivo}</div>
                  <div className="text-xs text-slate-500">
                    {dataHora(h.importadaEm ?? h.criadoEm)}
                    {h.resumo ? ` · ${totalResumo(h.resumo)} criados` : ''}
                  </div>
                </div>
                {h.status === 'IMPORTADA' && <Selo cor="verde" texto="Importada" />}
                {h.status === 'DESFEITA' && <Selo texto={`Desfeita em ${dataHora(h.desfeitaEm!)}`} />}
                {h.status === 'ANALISADA' && (
                  <Botao variante="secundario" onClick={() => executar('abrir', async () => setImp(await api<Importacao>(`/migracao/${h.id}`)))}>
                    Continuar
                  </Botao>
                )}
                {h.status === 'IMPORTADA' && (
                  <Botao variante="secundario" onClick={() => setDesfazer(h)} className="flex items-center gap-1">
                    <Undo2 className="h-4 w-4" /> Desfazer
                  </Botao>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
