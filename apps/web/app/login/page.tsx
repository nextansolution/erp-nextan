'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { Logo } from '@/components/Logo';
import { Aviso, Botao, Campo } from '@/components/ui';
import { api, salvarSessao, Sessao } from '@/lib/api';

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setEnviando(true);
    try {
      salvarSessao(await api<Sessao>('/auth/login', { metodo: 'POST', corpo: { email, senha } }));
      router.push('/inicio');
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="fundo-marca flex min-h-screen items-center justify-center p-4">
      <form onSubmit={entrar} className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-8 shadow-xl">
        <div className="space-y-4 pb-2"><Logo className="h-10" /><h1 className="text-xl font-bold text-marca-texto">Entrar no ERP</h1></div>
        <Aviso>{erro}</Aviso>
        <Campo rotulo="E-mail" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
        <Campo rotulo="Senha" type="password" required value={senha} onChange={(e) => setSenha(e.target.value)} />
        <Botao className="w-full" disabled={enviando}>
          {enviando ? 'Entrando…' : 'Entrar'}
        </Botao>
        <p className="text-center text-sm text-slate-500">
          Primeira vez? <Link href="/cadastro" className="text-marca underline">Cadastre sua empresa</Link>
        </p>
      </form>
    </main>
  );
}
