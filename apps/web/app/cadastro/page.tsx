'use client';

import { useRouter } from 'next/navigation';
import { FormEvent, useState } from 'react';
import { Logo } from '@/components/Logo';
import { Aviso, Botao, Campo } from '@/components/ui';
import { api, salvarSessao, Sessao } from '@/lib/api';

export default function Cadastro() {
  const router = useRouter();
  const [f, setF] = useState({ razaoSocial: '', cnpj: '', nome: '', email: '', senha: '' });
  const [erro, setErro] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});
  const mudar = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setCampos({});
    try {
      const s = await api<Sessao>('/auth/cadastro', {
        metodo: 'POST',
        corpo: { empresa: { razaoSocial: f.razaoSocial, cnpj: f.cnpj }, admin: { nome: f.nome, email: f.email, senha: f.senha } },
      });
      salvarSessao(s);
      router.push('/inicio');
    } catch (e: any) {
      setErro(e.message);
      setCampos(e.campos ?? {});
    }
  }

  return (
    <main className="fundo-marca flex min-h-screen items-center justify-center p-4">
      <form onSubmit={enviar} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-8 shadow-xl">
        <div className="space-y-4 pb-2"><Logo className="h-10" /><h1 className="text-xl font-bold text-marca-texto">Cadastrar empresa</h1></div>
        <Aviso>{erro}</Aviso>
        <Campo rotulo="Razão social" required value={f.razaoSocial} onChange={mudar('razaoSocial')} erro={campos['empresa.razaoSocial']} />
        <Campo rotulo="CNPJ" required value={f.cnpj} onChange={mudar('cnpj')} erro={campos['empresa.cnpj']} />
        <hr />
        <Campo rotulo="Seu nome" required value={f.nome} onChange={mudar('nome')} erro={campos['admin.nome']} />
        <Campo rotulo="E-mail" type="email" required value={f.email} onChange={mudar('email')} erro={campos['admin.email']} />
        <Campo rotulo="Senha (mínimo 8 caracteres)" type="password" required value={f.senha} onChange={mudar('senha')} erro={campos['admin.senha']} />
        <Botao className="w-full">Criar conta</Botao>
      </form>
    </main>
  );
}
