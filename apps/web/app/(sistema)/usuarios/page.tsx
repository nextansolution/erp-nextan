'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Campo, Selecao, Selo } from '@/components/ui';
import { api } from '@/lib/api';

const PERFIS: Record<string, string> = {
  ADMIN: 'Administrador',
  FINANCEIRO: 'Financeiro',
  OPERACIONAL: 'Operacional',
  LEITURA: 'Somente leitura',
};

export default function Usuarios() {
  const [lista, setLista] = useState<any[]>([]);
  const [novo, setNovo] = useState({ nome: '', email: '', senha: '', perfil: 'OPERACIONAL' });
  const [erro, setErro] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});

  const carregar = () => api('/usuarios').then(setLista);
  useEffect(() => {
    carregar();
  }, []);

  async function criar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setCampos({});
    try {
      await api('/usuarios', { metodo: 'POST', corpo: novo });
      setNovo({ nome: '', email: '', senha: '', perfil: 'OPERACIONAL' });
      carregar();
    } catch (e: any) {
      setErro(e.message);
      setCampos(e.campos ?? {});
    }
  }

  async function alterar(id: string, corpo: object) {
    setErro('');
    try {
      await api(`/usuarios/${id}`, { metodo: 'PATCH', corpo });
      carregar();
    } catch (e: any) {
      setErro(e.message);
    }
  }

  return (
    <>
      <Cabecalho titulo="Usuários" />
      <Aviso>{erro}</Aviso>
      <div className="my-4 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Nome</th>
              <th className="p-3">E-mail</th>
              <th className="p-3">Perfil</th>
              <th className="p-3">Último acesso</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {lista.map((u) => (
              <tr key={u.id} className="border-t">
                <td className="p-3">
                  {u.nome} {!u.ativo && <Selo texto="Inativo" />}
                </td>
                <td className="p-3">{u.email}</td>
                <td className="p-3">
                  <select value={u.perfil} onChange={(e) => alterar(u.id, { perfil: e.target.value })} className="rounded border px-2 py-1">
                    {Object.entries(PERFIS).map(([v, r]) => (
                      <option key={v} value={v}>
                        {r}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-3">{u.ultimoLoginEm ? new Date(u.ultimoLoginEm).toLocaleString('pt-BR') : 'nunca'}</td>
                <td className="p-3 text-right">
                  <button onClick={() => alterar(u.id, { ativo: !u.ativo })} className="text-marca underline">
                    {u.ativo ? 'Desativar' : 'Reativar'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form onSubmit={criar} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-5">
        <h2 className="font-medium md:col-span-5">Novo usuário</h2>
        <Campo rotulo="Nome" required value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} erro={campos.nome} />
        <Campo rotulo="E-mail" type="email" required value={novo.email} onChange={(e) => setNovo({ ...novo, email: e.target.value })} erro={campos.email} />
        <Campo rotulo="Senha inicial" type="password" required value={novo.senha} onChange={(e) => setNovo({ ...novo, senha: e.target.value })} erro={campos.senha} />
        <Selecao rotulo="Perfil" value={novo.perfil} onChange={(e) => setNovo({ ...novo, perfil: e.target.value })}>
          {Object.entries(PERFIS).map(([v, r]) => (
            <option key={v} value={v}>
              {r}
            </option>
          ))}
        </Selecao>
        <div className="flex items-end">
          <Botao className="w-full">Adicionar</Botao>
        </div>
      </form>
    </>
  );
}
