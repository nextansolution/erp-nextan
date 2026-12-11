'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { Camera, Mic, Send } from 'lucide-react';
import { BarraSalvar } from '@/components/BarraSalvar';
import { Aviso, Botao, Cabecalho, Caixa, Campo, Selo } from '@/components/ui';
import { ResultadoTeste, Teste } from '@/components/ResultadoTeste';
import { copiarTexto, NAO_COPIOU } from '@/lib/copiar';
import { api } from '@/lib/api';

type Envio = { tipo: 'texto' | 'botoes' | 'documento' | 'modelo'; texto?: string; botoes?: { id: string; titulo: string }[]; nomeArquivo?: string; nome?: string };
type Bolha = { de: 'eu' | 'erp'; texto: string; botoes?: { id: string; titulo: string }[]; audio?: boolean };

const VAZIO = { phoneNumberId: '', wabaId: '', numeroExibicao: '', token: '', appSecret: '', modeloBoleto: '', modeloAgenda: '', modeloIdioma: 'pt_BR', ativo: true };
type Form = typeof VAZIO;

const MODELO_AGENDA = 'Lembrete: {{1}}\nQuando: {{2}}\nCom/onde: {{3}}';
const MODELO_SUGERIDO = 'Olá, {{1}}! Segue o seu boleto de {{2}}, com vencimento em {{3}}.\nLinha digitável ou Pix: {{4}}';

/** Converte as respostas do ERP em bolhas da conversa. */
const bolhas = (r: Envio[]): Bolha[] =>
  r.map((e) => ({ de: 'erp', texto: e.texto ?? (e.tipo === 'documento' ? `📄 ${e.nomeArquivo}` : `Modelo ${e.nome}`), botoes: e.botoes }));

/** Texto do WhatsApp: *negrito* vira negrito. */
function TextoWhats({ texto }: { texto: string }) {
  return (
    <>
      {texto.split(/(\*[^*\n]+\*)/g).map((p, i) => (p.startsWith('*') && p.endsWith('*') && p.length > 2 ? <strong key={i}>{p.slice(1, -1)}</strong> : <span key={i}>{p}</span>))}
    </>
  );
}

/** WhatsApp da empresa: conversa de teste (simulador) e configuração do número na Meta. */
export default function WhatsappDaEmpresa() {
  const [aba, setAba] = useState<'conversa' | 'config'>('conversa');
  const [status, setStatus] = useState<any>(null);
  const [admin, setAdmin] = useState(false);

  useEffect(() => {
    api('/whatsapp/status').then(setStatus).catch(() => setStatus(null));
    api('/whatsapp/conta')
      .then(() => setAdmin(true))
      .catch(() => setAdmin(false));
  }, []);

  return (
    <>
      <Link href="/integracoes" className="mb-2 inline-block text-sm text-marca underline">
        ← Integrações
      </Link>
      <Cabecalho titulo="WhatsApp" />
      <p className="mb-4 text-sm text-slate-600">
        Mande despesas, fotos de cupom ou de boleto e pedidos de boleto para o ERP pelo WhatsApp, por texto ou áudio. O ERP entende, mostra o que vai fazer e só grava
        quando você toca em <strong>Confirmar</strong>.
      </p>
      {status && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm">
          <Selo texto={status.configurado ? 'Número ligado na Meta' : status.simulado ? 'Modo de testes (sem a Meta)' : 'Número não configurado'} cor={status.configurado ? 'verde' : status.simulado ? 'azul' : 'vermelho'} />
          <Selo texto={status.assistente ? 'IA ligada' : 'IA desligada'} cor={status.assistente ? 'verde' : 'vermelho'} />
          <Selo texto={status.audio ? 'Entende áudio' : 'Áudio desligado'} cor={status.audio ? 'verde' : 'cinza'} />
        </div>
      )}
      <div className="mb-4 flex gap-2 border-b border-slate-200">
        {(
          [
            ['conversa', 'Testar conversa'],
            ...(admin ? [['config', 'Configuração']] : []),
          ] as [typeof aba, string][]
        ).map(([v, r]) => (
          <button key={v} onClick={() => setAba(v)} className={`-mb-px border-b-2 px-3 py-2 text-sm ${aba === v ? 'border-marca font-medium text-marca' : 'border-transparent text-slate-500'}`}>
            {r}
          </button>
        ))}
      </div>
      {aba === 'conversa' ? <Simulador /> : <Configuracao />}
    </>
  );
}

function Simulador() {
  const [conversa, setConversa] = useState<Bolha[]>([]);
  const [texto, setTexto] = useState('');
  const [comoAudio, setComoAudio] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const fim = useRef<HTMLDivElement>(null);
  const arquivo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api('/whatsapp/simulador')
      .then((h: any[]) => setConversa(h.map((m) => ({ de: m.direcao === 'ENTRADA' ? 'eu' : 'erp', texto: m.texto ?? `[${m.tipo}]`, audio: m.tipo === 'audio' }))))
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    fim.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [conversa]);

  async function mandar(corpo: object, minha: Bolha | null) {
    setErro('');
    setOcupado(true);
    if (minha) setConversa((c) => [...c, minha]);
    try {
      const r = await api('/whatsapp/simulador', { metodo: 'POST', corpo });
      setConversa((c) => [...c, ...bolhas(r.respostas)]);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    const t = texto.trim();
    if (!t) return;
    setTexto('');
    mandar(comoAudio ? { audioTexto: t } : { texto: t }, { de: 'eu', texto: t, audio: comoAudio });
  }

  function escolherArquivo(f: File | undefined) {
    if (!f) return;
    if (f.size > 8 * 1024 * 1024) return setErro('Arquivo maior que 8 MB.');
    const leitor = new FileReader();
    leitor.onload = () => mandar({ arquivo: { tipo: f.type || 'application/octet-stream', base64: String(leitor.result) }, texto: texto.trim() || undefined }, { de: 'eu', texto: `${f.type.includes('pdf') ? '📄' : '📷'} ${f.name}${texto.trim() ? ` · ${texto.trim()}` : ''}` });
    leitor.readAsDataURL(f);
    setTexto('');
  }

  return (
    <section className="mx-auto max-w-xl">
      <p className="mb-3 text-sm text-slate-600">
        Esta conversa funciona igual ao WhatsApp, mas sem passar pela Meta: serve para testar. Experimente <em>"gastei 120 de gasolina"</em>, <em>"almocei 45 no cartão"</em>, a
        foto de um cupom, ou <em>"o cliente X pediu o boleto"</em>.
      </p>
      <Aviso>{erro}</Aviso>
      <div className="flex h-[60vh] min-h-80 flex-col rounded-xl border border-slate-200 bg-[#efeae2] shadow-sm">
        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {conversa.length === 0 && <p className="mt-8 text-center text-sm text-slate-500">Nenhuma mensagem ainda.</p>}
          {conversa.map((b, i) => (
            <div key={i} className={`flex ${b.de === 'eu' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm shadow-sm ${b.de === 'eu' ? 'bg-[#d9fdd3]' : 'bg-white'}`}>
                {b.audio && <span className="mr-1 text-slate-500">🎤</span>}
                <TextoWhats texto={b.texto} />
                {b.botoes && (
                  <div className="mt-2 grid gap-1 border-t border-slate-100 pt-2">
                    {b.botoes.map((x) => (
                      <button
                        key={x.id}
                        disabled={ocupado}
                        onClick={() => mandar({ botaoId: x.id, texto: x.titulo }, { de: 'eu', texto: x.titulo })}
                        className="rounded py-2 text-center font-medium text-sky-700 hover:bg-sky-50 disabled:opacity-50"
                      >
                        {x.titulo}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {ocupado && <p className="text-xs text-slate-500">ERP digitando…</p>}
          <div ref={fim} />
        </div>
        <form onSubmit={enviar} className="flex items-center gap-2 border-t border-slate-200 bg-white p-2">
          <button type="button" title="Mandar foto ou PDF" aria-label="Mandar foto ou PDF" onClick={() => arquivo.current?.click()} className="rounded-full p-2 text-slate-500 hover:bg-slate-100">
            <Camera className="h-5 w-5" />
          </button>
          <input ref={arquivo} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => escolherArquivo(e.target.files?.[0])} />
          <button
            type="button"
            title="Simular áudio: o que você digitar chega como se fosse um áudio já transcrito"
            aria-pressed={comoAudio}
            onClick={() => setComoAudio((x) => !x)}
            className={`rounded-full p-2 ${comoAudio ? 'bg-marca text-white' : 'text-slate-500 hover:bg-slate-100'}`}
          >
            <Mic className="h-5 w-5" />
          </button>
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={comoAudio ? 'Fale (digite) o áudio…' : 'Mensagem'}
            className="min-w-0 flex-1 rounded-full border border-slate-300 px-4 py-2 text-base"
            aria-label="Mensagem"
          />
          <button disabled={ocupado || !texto.trim()} aria-label="Enviar" className="rounded-full bg-marca p-2 text-white disabled:opacity-40">
            <Send className="h-5 w-5" />
          </button>
        </form>
      </div>
      <p className="mt-2 text-xs text-slate-500">No WhatsApp de verdade, o ERP só responde aos celulares cadastrados em Configurações › Usuários.</p>
    </section>
  );
}

function Configuracao() {
  const [f, setF] = useState<Form>(VAZIO);
  const [salvo, setSalvo] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [testando, setTestando] = useState(false);
  const [teste, setTeste] = useState<Teste | null>(null);

  useEffect(() => {
    api('/whatsapp/conta').then((c) => {
      if (!c) return;
      setSalvo(c);
      setF(Object.fromEntries(Object.keys(VAZIO).map((k) => [k, k === 'token' || k === 'appSecret' ? '' : (c[k] ?? (k === 'ativo' ? true : ''))])) as Form);
    });
  }, []);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const txt = (k: keyof Form) => ({ value: f[k] as string, onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value as any), erro: campos[k] });
  const urlWebhook = salvo ? `${typeof window !== 'undefined' ? window.location.origin : ''}${salvo.webhookCaminho}` : '';

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setOk('');
    setCampos({});
    try {
      const c = await api('/whatsapp/conta', { metodo: 'PUT', corpo: { ...f, token: f.token || undefined, appSecret: f.appSecret || undefined, wabaId: f.wabaId || null } });
      setSalvo(c);
      setF((x) => ({ ...x, token: '', appSecret: '' }));
      setOk('Configuração salva. Agora clique em "Testar conexão", ao lado do Salvar.');
    } catch (e: any) {
      setErro(e.message);
      setCampos(e.campos ?? {});
    }
  }

  async function testar() {
    setErro('');
    setOk('');
    setTestando(true);
    try {
      const r = await api('/whatsapp/conta/testar', { metodo: 'POST' });
      setTeste({ ok: !!r.ok, etapas: [{ nome: 'WhatsApp', ok: !!r.ok, detalhe: r.mensagem }] });
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setTestando(false);
    }
  }

  async function copiar(t: string, oque: string) {
    setErro('');
    setOk('');
    if (await copiarTexto(t)) setOk(`Copiado: ${oque}. Agora cole na Meta.`);
    else setErro(NAO_COPIOU);
  }

  return (
    <form onSubmit={salvar} className="space-y-6">
      <Aviso>{erro}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>
      <ResultadoTeste titulo="Teste do WhatsApp" teste={teste} aoFechar={() => setTeste(null)} />
      {salvo?.ultimoErro && <Aviso fixo>Último teste falhou: {salvo.ultimoErro}</Aviso>}

      <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
        <h2 className="font-medium text-slate-900">Como ligar (uma vez só)</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            No <strong>Meta for Developers</strong> (developers.facebook.com), crie um app do tipo Empresa e adicione o produto <strong>WhatsApp</strong>.
          </li>
          <li>Ligue o número da empresa (pode ser o mesmo do WhatsApp Business que vocês já usam) e copie o <strong>Phone number ID</strong> e o <strong>WhatsApp Business Account ID</strong>.</li>
          <li>Crie um usuário do sistema no Gerenciador de Negócios com permissão no WhatsApp e gere um <strong>token permanente</strong>. Em Configurações do app › Básico, copie a <strong>Chave secreta do app</strong>.</li>
          <li>Salve aqui e, em WhatsApp › Configuração do app na Meta, cole a <strong>URL de retorno</strong> e o <strong>token de verificação</strong> que aparecem abaixo. Assine o campo <em>messages</em>.</li>
          <li>Cadastre o celular de cada pessoa da equipe em Configurações › Usuários.</li>
        </ol>
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-2">
        <h2 className="font-medium md:col-span-2">Número na Meta</h2>
        <Campo rotulo="Phone number ID" inputMode="numeric" required {...txt('phoneNumberId')} />
        <Campo rotulo="WhatsApp Business Account ID" inputMode="numeric" {...txt('wabaId')} />
        <Campo rotulo="Número (como o cliente vê)" placeholder="(41) 3333-4444" {...txt('numeroExibicao')} />
        <Campo rotulo={salvo?.tokenConfigurado ? 'Token de acesso (em branco = manter)' : 'Token de acesso permanente'} type="password" autoComplete="off" {...txt('token')} />
        <Campo rotulo={salvo?.appSecretConfigurado ? 'Chave secreta do app (em branco = manter)' : 'Chave secreta do app (App Secret)'} type="password" autoComplete="off" {...txt('appSecret')} />
        <div className="flex items-end pb-2">
          <Caixa rotulo="Ativo" marcado={f.ativo} onChange={(v) => set('ativo', v)} />
        </div>
      </section>

      {salvo && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-medium">Para colar na Meta</h2>
          {[
            ['URL de retorno (callback URL)', urlWebhook],
            ['Token de verificação', salvo.tokenVerificacao],
          ].map(([r, v]) => (
            <div key={r}>
              <p className="text-sm text-slate-500">{r}</p>
              <div className="flex gap-2">
                <code className="min-w-0 flex-1 select-all break-all rounded bg-slate-50 px-2 py-1 text-xs">{v}</code>
                <Botao type="button" variante="secundario" onClick={() => copiar(v, r)}>
                  Copiar
                </Botao>
              </div>
            </div>
          ))}
          <p className="text-xs text-slate-500">A Meta só aceita endereço com https: precisa do domínio próprio do ERP.</p>
        </section>
      )}

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-2">
        <h2 className="font-medium md:col-span-2">Modelo de mensagem do boleto</h2>
        <p className="text-sm text-slate-600 md:col-span-2">
          Quando o cliente não escreveu para a empresa nas últimas 24 horas, a Meta só deixa mandar mensagem com um modelo aprovado por ela (categoria Utilidade). Crie no
          Gerenciador do WhatsApp um modelo com um PDF no cabeçalho e este texto, e escreva aqui o nome que você deu:
        </p>
        <pre className="whitespace-pre-wrap rounded bg-slate-50 p-3 text-xs md:col-span-2">{MODELO_SUGERIDO}</pre>
        <Campo rotulo="Nome do modelo na Meta" placeholder="boleto_cobranca" {...txt('modeloBoleto')} />
        <Campo rotulo="Idioma do modelo" {...txt('modeloIdioma')} />
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-2">
        <h2 className="font-medium md:col-span-2">Modelo do aviso da agenda</h2>
        <p className="text-sm text-slate-600 md:col-span-2">
          O aviso dos compromissos vai para o WhatsApp de quem vai ao compromisso. Se a pessoa não falou com o número da empresa nas últimas 24 horas, a Meta exige um modelo aprovado
          (categoria Utilidade). Crie um com este texto e três botões de resposta rápida, nesta ordem: <strong>👍 Ok</strong>, <strong>Lembrar em 15 min</strong> e{' '}
          <strong>Desmarcar</strong>.
        </p>
        <pre className="whitespace-pre-wrap rounded bg-slate-50 p-3 text-xs md:col-span-2">{MODELO_AGENDA}</pre>
        <Campo rotulo="Nome do modelo na Meta" placeholder="lembrete_agenda" {...txt('modeloAgenda')} />
      </section>

      <BarraSalvar>
        {salvo && (
          <Botao type="button" variante="secundario" onClick={testar} disabled={testando}>
            {testando ? 'Testando…' : 'Testar conexão'}
          </Botao>
        )}
        <Botao>Salvar</Botao>
      </BarraSalvar>
    </form>
  );
}
