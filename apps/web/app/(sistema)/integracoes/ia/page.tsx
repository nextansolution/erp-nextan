'use client';

import Link from 'next/link';
import { FormEvent, useEffect, useState } from 'react';
import { BarraSalvar } from '@/components/BarraSalvar';
import { Aviso, Botao, Cabecalho, Campo, Selecao, Selo } from '@/components/ui';
import { ResultadoTeste, Teste } from '@/components/ResultadoTeste';
import { api } from '@/lib/api';

type Provedor = 'LOCAL' | 'ANTHROPIC';

/** Escolha da IA da empresa: gratuita no servidor (testes) ou Claude (Anthropic). */
export default function InteligenciaArtificial() {
  const [dados, setDados] = useState<any>(null);
  const [provedor, setProvedor] = useState<Provedor>('LOCAL');
  const [chave, setChave] = useState('');
  const [modelo, setModelo] = useState('claude-opus-5-5');
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [testando, setTestando] = useState(false);
  const [teste, setTeste] = useState<Teste | null>(null);

  const carregar = () =>
    api('/ia')
      .then((d) => {
        setDados(d);
        setProvedor(d.provedor ?? d.emUso?.provedor ?? 'LOCAL');
        setModelo(d.modeloAnthropic);
      })
      .catch((e) => setErro(e.message));
  useEffect(() => {
    carregar();
  }, []);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setOk('');
    setCampos({});
    try {
      await api('/ia', { metodo: 'PUT', corpo: { provedor, chaveAnthropic: chave || undefined, modeloAnthropic: modelo } });
      setChave('');
      setOk('Escolha salva. Use "Testar" para conferir se a IA está respondendo.');
      carregar();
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
      const r = await api('/ia/testar', { metodo: 'POST' });
      setTeste({ ok: !!r.ok, etapas: [{ nome: 'Inteligência artificial', ok: !!r.ok, detalhe: r.mensagem }] });
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setTestando(false);
    }
  }

  if (!dados) return <Aviso>{erro}</Aviso>;

  return (
    <form onSubmit={salvar} className="space-y-6">
      <div>
        <Link href="/integracoes" className="mb-2 inline-block text-sm text-marca underline">
          ← Integrações
        </Link>
        <Cabecalho titulo="Inteligência artificial">
          <Botao type="button" variante="secundario" onClick={testar} disabled={testando}>
            {testando ? 'Testando…' : 'Testar'}
          </Botao>
        </Cabecalho>
      </div>
      <p className="text-sm text-slate-600">
        A IA responde no Assistente e no WhatsApp e sugere a classificação fiscal dos produtos. Ela nunca grava nem envia nada sozinha: tudo passa pelo seu Confirmar.
      </p>
      <div className="flex flex-wrap gap-2 text-sm">
        {dados.emUso ? <Selo texto={`Em uso: ${dados.emUso.nome}`} cor="verde" /> : <Selo texto="Nenhuma IA ligada" cor="vermelho" />}
      </div>
      <Aviso>{erro}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>
      <ResultadoTeste titulo="Teste da inteligência artificial" teste={teste} aoFechar={() => setTeste(null)} />
      {!dados.emUso && dados.motivo && <Aviso fixo>{dados.motivo}</Aviso>}

      <div className="grid gap-4 lg:grid-cols-2">
        {(['LOCAL', 'ANTHROPIC'] as Provedor[]).map((p) => {
          const o = dados.opcoes[p];
          const marcado = provedor === p;
          return (
            <label
              key={p}
              className={`flex cursor-pointer flex-col rounded-xl border-2 bg-white p-5 shadow-sm ${marcado ? 'border-marca' : 'border-slate-200'}`}
            >
              <span className="flex items-center gap-3">
                <input type="radio" name="provedor" checked={marcado} onChange={() => setProvedor(p)} className="h-5 w-5 accent-[#66419b]" />
                <span className="font-medium">{o.nome}</span>
                {p === 'LOCAL' && <Selo texto="Para testes" cor="azul" />}
                {p === 'ANTHROPIC' && <Selo texto="Para o dia a dia e para vender" cor="verde" />}
              </span>
              <ul className="mt-3 space-y-2 text-sm text-slate-600">
                {o.observacoes.map((t: string) => {
                  const [titulo, ...resto] = t.split(': ');
                  return (
                    <li key={t}>
                      <strong className="text-slate-800">{titulo}:</strong> {resto.join(': ')}
                    </li>
                  );
                })}
              </ul>
              {p === 'LOCAL' && !dados.localInstalada && <p className="mt-3 text-sm text-red-700">Ainda não instalada neste servidor (serviço ollama).</p>}
            </label>
          );
        })}
      </div>

      {provedor === 'ANTHROPIC' && (
        <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-2">
          <h2 className="font-medium md:col-span-2">Chave da Anthropic</h2>
          <Campo
            rotulo={dados.chaveConfigurada ? 'Chave da API (em branco = manter a atual)' : 'Chave da API (começa com sk-ant-)'}
            type="password"
            autoComplete="off"
            value={chave}
            onChange={(e) => setChave(e.target.value)}
            erro={campos.chaveAnthropic}
          />
          <Selecao rotulo="Modelo" value={modelo} onChange={(e) => setModelo(e.target.value)}>
            {dados.modelos.map((m: any) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
          </Selecao>
          <p className="text-xs text-slate-500 md:col-span-2">
            Crie a chave em console.anthropic.com (Settings › API keys), com a conta da empresa e um limite de gasto mensal. Ela fica guardada com criptografia e nunca
            aparece de volta na tela.
            {!dados.chaveConfigurada && dados.chaveNoServidor && ' Enquanto não colar uma chave aqui, o ERP usa a chave cadastrada no servidor.'}
          </p>
        </section>
      )}

      <BarraSalvar>
        <Botao>Salvar</Botao>
      </BarraSalvar>
    </form>
  );
}
