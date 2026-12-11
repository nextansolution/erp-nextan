'use client';

import Link from 'next/link';
import { BarraSalvar } from '@/components/BarraSalvar';
import { FormEvent, useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Caixa, Campo } from '@/components/ui';
import { ResultadoTeste, Teste } from '@/components/ResultadoTeste';
import { api } from '@/lib/api';

const VAZIO = {
  nomeRemetente: '',
  endereco: '',
  usuario: '',
  senha: '',
  smtpHost: '',
  smtpPorta: '465',
  smtpSeguro: true,
  imapHost: '',
  imapPorta: '993',
  imapSeguro: true,
  pastaEntrada: 'INBOX',
  pastaEnviados: 'INBOX.Sent',
  enviarBoletoAutomatico: true,
  ativo: true,
};
type Form = typeof VAZIO;

/** Caixa de e-mail da empresa (hospedagem/cPanel): envia boletos e lê as respostas dos clientes. */
export default function EmailDaEmpresa() {
  const [f, setF] = useState<Form>(VAZIO);
  const [salvo, setSalvo] = useState<any>(null);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [testando, setTestando] = useState(false);
  const [teste, setTeste] = useState<Teste | null>(null);

  useEffect(() => {
    api('/email/conta').then((c) => {
      if (!c) return;
      setSalvo(c);
      setF(Object.fromEntries(Object.keys(VAZIO).map((k) => [k, k === 'senha' ? '' : c[k] == null ? '' : typeof c[k] === 'number' ? String(c[k]) : c[k]])) as Form);
    });
  }, []);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const txt = (k: keyof Form) => ({ value: f[k] as string, onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value as any), erro: campos[k] });

  // No cPanel o usuário costuma ser o próprio endereço e o servidor, mail.<domínio>.
  function preencherPeloEndereco() {
    const dominio = f.endereco.split('@')[1];
    if (!dominio) return;
    setF((x) => ({ ...x, usuario: x.usuario || x.endereco, smtpHost: x.smtpHost || `mail.${dominio}`, imapHost: x.imapHost || `mail.${dominio}` }));
  }

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setOk('');
    setCampos({});
    try {
      const c = await api('/email/conta', { metodo: 'PUT', corpo: { ...f, senha: f.senha || undefined, imapHost: f.imapHost || null } });
      setSalvo(c);
      setF((x) => ({ ...x, senha: '' }));
      setOk('Configuração salva. Use "Testar conexão" para conferir.');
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
      const r = await api('/email/conta/testar', { metodo: 'POST' });
      const smtpOk = r.smtp.startsWith('ok');
      const imapOk = r.imap.startsWith('ok') || r.imap === 'não configurado';
      setTeste({
        ok: smtpOk && imapOk,
        etapas: [
          { nome: 'Envio (SMTP)', ok: smtpOk, detalhe: r.smtp },
          { nome: 'Leitura das respostas (IMAP)', ok: imapOk, detalhe: r.imap },
        ],
      });
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setTestando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="space-y-6">
      <Cabecalho titulo="E-mail da empresa">
        <Link href="/email/enviados" className="self-center text-sm text-marca underline">
          Ver e-mails enviados
        </Link>
        {salvo && (
          <Botao type="button" variante="secundario" onClick={testar} disabled={testando}>
            {testando ? 'Testando…' : 'Testar conexão'}
          </Botao>
        )}
      </Cabecalho>
      <p className="text-sm text-slate-600">
        O ERP manda os boletos por este e-mail e lê a caixa de entrada para trazer as respostas dos clientes para dentro do sistema. As respostas continuam
        chegando normalmente no seu programa de e-mail.
      </p>
      <Aviso>{erro}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>
      <ResultadoTeste titulo="Teste do e-mail da empresa" teste={teste} aoFechar={() => setTeste(null)} />
      {salvo?.ultimoErro && <Aviso fixo>Última leitura da caixa falhou: {salvo.ultimoErro}</Aviso>}
      {salvo?.ultimaLeituraEm && !salvo.ultimoErro && <p className="text-xs text-slate-500">Caixa de entrada lida pela última vez em {new Date(salvo.ultimaLeituraEm).toLocaleString('pt-BR')}.</p>}

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-2">
        <h2 className="font-medium md:col-span-2">Conta</h2>
        <Campo rotulo="Nome que o cliente vê" placeholder="Financeiro NEXTAN" required {...txt('nomeRemetente')} />
        <Campo rotulo="Endereço de e-mail" type="email" placeholder="financeiro@nextan.com.br" required {...txt('endereco')} onBlur={preencherPeloEndereco} />
        <Campo rotulo="Usuário" required {...txt('usuario')} />
        <Campo rotulo={salvo?.senhaConfigurada ? 'Senha (em branco = manter a atual)' : 'Senha'} type="password" autoComplete="new-password" {...txt('senha')} />
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-3">
        <h2 className="font-medium md:col-span-3">Envio (SMTP)</h2>
        <Campo rotulo="Servidor" placeholder="mail.nextan.com.br" required {...txt('smtpHost')} />
        <Campo rotulo="Porta" inputMode="numeric" {...txt('smtpPorta')} />
        <div className="flex items-end pb-2">
          <Caixa rotulo="SSL/TLS (porta 465)" marcado={f.smtpSeguro} onChange={(v) => set('smtpSeguro', v)} />
        </div>
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-3">
        <h2 className="font-medium md:col-span-3">Leitura das respostas (IMAP)</h2>
        <Campo rotulo="Servidor (vazio = não ler respostas)" placeholder="mail.nextan.com.br" {...txt('imapHost')} />
        <Campo rotulo="Porta" inputMode="numeric" {...txt('imapPorta')} />
        <div className="flex items-end pb-2">
          <Caixa rotulo="SSL/TLS (porta 993)" marcado={f.imapSeguro} onChange={(v) => set('imapSeguro', v)} />
        </div>
        <Campo rotulo="Pasta de entrada" {...txt('pastaEntrada')} />
        <Campo rotulo="Pasta de enviados (cópia do que o ERP manda)" placeholder="INBOX.Sent" {...txt('pastaEnviados')} />
      </section>

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <Caixa rotulo="Enviar o boleto por e-mail automaticamente quando ele for emitido" marcado={f.enviarBoletoAutomatico} onChange={(v) => set('enviarBoletoAutomatico', v)} />
        <Caixa rotulo="Ativo" marcado={f.ativo} onChange={(v) => set('ativo', v)} />
      </section>

      <BarraSalvar>
          <Botao>Salvar</Botao>
      </BarraSalvar>
    </form>
  );
}
