'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { Dialogo } from './Dialogo';
import { ResultadoTeste, Teste } from './ResultadoTeste';
import { Aviso, Botao, Campo } from './ui';

/**
 * E-mail de envio do usuário: OS, e-mail avulso e respostas que ele manda saem pela caixa dele
 * (mesmo servidor do e-mail da empresa). Boleto e avisos automáticos continuam pela caixa geral.
 */
export function EmailEnvioUsuario({ u, aoSalvar }: { u: any; aoSalvar: () => void }) {
  const [aberto, setAberto] = useState(false);
  const [email, setEmail] = useState(u.emailEnvio ?? '');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [teste, setTeste] = useState<Teste | null>(null);

  function abrir() {
    setEmail(u.emailEnvio ?? '');
    setSenha('');
    setErro('');
    setAberto(true);
  }

  async function salvar(corpo: object, mensagem: string) {
    setErro('');
    setOk('');
    setOcupado(true);
    try {
      await api(`/usuarios/${u.id}`, { metodo: 'PATCH', corpo });
      setOk(mensagem);
      setAberto(false);
      aoSalvar();
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  async function testar() {
    setErro('');
    setOcupado(true);
    try {
      const r = await api(`/email/usuarios/${u.id}/testar`, { metodo: 'POST' });
      const okSmtp = String(r.smtp).startsWith('ok');
      setTeste({ ok: okSmtp, etapas: [{ nome: `Envio (SMTP) de ${u.emailEnvio}`, ok: okSmtp, detalhe: r.smtp }] });
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <>
      <Aviso tipo="ok">{ok}</Aviso>
      {!aberto && <Aviso>{erro}</Aviso>}
      <ResultadoTeste titulo={`Teste do e-mail de ${u.nome}`} teste={teste} aoFechar={() => setTeste(null)} />
      <div className="flex flex-wrap items-center gap-2">
        <span className={u.emailEnvio ? 'text-slate-800' : 'text-slate-500'}>{u.emailEnvio ?? 'E-mail geral'}</span>
        <button type="button" onClick={abrir} className="text-marca underline">
          {u.emailEnvio ? 'Alterar' : 'Configurar'}
        </button>
        {u.emailEnvio && u.emailEnvioSenhaConfigurada && (
          <button type="button" onClick={testar} disabled={ocupado} className="text-marca underline disabled:opacity-50">
            {ocupado ? 'Testando…' : 'Testar'}
          </button>
        )}
      </div>
      {aberto && (
        <Dialogo titulo={`E-mail de envio de ${u.nome}`} aoFechar={() => setAberto(false)}>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              salvar({ emailEnvio: email.trim() || null, ...(senha ? { emailEnvioSenha: senha } : {}) }, email.trim() ? `E-mail de envio de ${u.nome} salvo. Clique em Testar para conferir.` : `${u.nome} volta a enviar pelo e-mail geral.`);
            }}
          >
            <Aviso>{erro}</Aviso>
            <p className="text-sm text-slate-600">
              A OS, o e-mail avulso e as respostas que {u.nome} mandar saem por esta caixa, com o nome dele. Usa o mesmo servidor do e-mail da empresa. O boleto e os avisos
              automáticos continuam saindo pelo e-mail geral. A resposta do cliente chega para {u.nome} e também para o e-mail geral, que o ERP lê.
            </p>
            <Campo rotulo="E-mail de envio" type="email" placeholder="nome@suaempresa.com.br" value={email} onChange={(e) => setEmail(e.target.value)} />
            <Campo
              rotulo={u.emailEnvioSenhaConfigurada ? 'Senha do e-mail (em branco = manter a atual)' : 'Senha do e-mail'}
              type="password"
              autoComplete="new-password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
            />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              {u.emailEnvio ? (
                <Botao type="button" variante="secundario" disabled={ocupado} onClick={() => salvar({ emailEnvio: null }, `${u.nome} volta a enviar pelo e-mail geral.`)}>
                  Usar o e-mail geral
                </Botao>
              ) : (
                <span />
              )}
              <Botao disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</Botao>
            </div>
          </form>
        </Dialogo>
      )}
    </>
  );
}
