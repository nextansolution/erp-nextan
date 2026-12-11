'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Campo, Selecao, Selo } from '@/components/ui';
import { EmailEnvioUsuario } from '@/components/EmailEnvioUsuario';
import { CLASSE_DESTAQUE } from '@/lib/destaque';
import { api } from '@/lib/api';

const PERFIS: Record<string, string> = {
  ADMIN: 'Administrador',
  FINANCEIRO: 'Financeiro',
  OPERACIONAL: 'Operacional',
  LEITURA: 'Somente leitura',
};

/** 5541999991111 → (41) 99999-1111 */
function formatarCelular(n: string) {
  const d = n.replace(/^55/, '');
  return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : n;
}

export default function Usuarios() {
  const [lista, setLista] = useState<any[]>([]);
  const [novo, setNovo] = useState({ nome: '', email: '', senha: '', perfil: 'OPERACIONAL', whatsapp: '' });
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  /** Usuário recém-criado ou alterado: fica selecionado na lista. */
  const [destaque, setDestaque] = useState<string | null>(null);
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
      setOk('');
      const u = await api('/usuarios', { metodo: 'POST', corpo: { ...novo, whatsapp: novo.whatsapp || null } });
      setDestaque(u?.id ?? null);
      setOk(`Usuário ${novo.nome} criado.`);
      setNovo({ nome: '', email: '', senha: '', perfil: 'OPERACIONAL', whatsapp: '' });
      carregar();
    } catch (e: any) {
      setErro(e.message);
      setCampos(e.campos ?? {});
    }
  }

  async function alterar(id: string, corpo: object) {
    setErro('');
    try {
      setOk('');
      await api(`/usuarios/${id}`, { metodo: 'PATCH', corpo });
      setDestaque(id);
      setOk('Usuário salvo.');
      carregar();
    } catch (e: any) {
      setErro(e.message);
    }
  }

  return (
    <>
      <Cabecalho titulo="Usuários" />
      <Aviso>{erro}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>
      <div className="my-4 overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
        <table className="tabela-cartoes w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="p-3">Nome</th>
              <th className="p-3">E-mail</th>
              <th className="p-3">Perfil</th>
              <th className="p-3" title="Celular de onde a pessoa manda despesas e pedidos ao ERP pelo WhatsApp">WhatsApp</th>
              <th className="p-3" title="Caixa por onde saem a OS e os e-mails que a pessoa manda">E-mail de envio</th>
              <th className="p-3">Último acesso</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {lista.map((u) => (
              <tr key={u.id} className={`border-t ${u.id === destaque ? CLASSE_DESTAQUE : ''}`}>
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
                <td className="p-3">
                  <input
                    key={u.whatsapp ?? 'vazio'}
                    defaultValue={u.whatsapp ? formatarCelular(u.whatsapp) : ''}
                    placeholder="(41) 99999-0000"
                    inputMode="tel"
                    aria-label={`WhatsApp de ${u.nome}`}
                    onBlur={(e) => {
                      const v = e.target.value.replace(/\D/g, '');
                      if (v !== (u.whatsapp ?? '').replace(/^55/, '') && v !== (u.whatsapp ?? '')) alterar(u.id, { whatsapp: v || null });
                    }}
                    className="w-40 rounded border px-2 py-1"
                  />
                </td>
                <td className="p-3">
                  <EmailEnvioUsuario u={u} aoSalvar={() => {
                    setDestaque(u.id);
                    carregar();
                  }} />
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
      <p className="mb-4 text-sm text-slate-600">
        O <strong>WhatsApp</strong> de cada usuário é o celular de onde ele pode mandar despesas, fotos de cupom e pedidos de boleto para o ERP. O ERP só conversa com
        os números cadastrados aqui, e cada um só faz o que o perfil dele permite.
      </p>
      <p className="mb-4 text-sm text-slate-600">
        O <strong>E-mail de envio</strong> é a caixa por onde saem a OS, os e-mails avulsos e as respostas que a pessoa manda. Sem ele, sai pelo e-mail geral da empresa.
        Boleto e avisos automáticos saem sempre pelo e-mail geral.
      </p>
      <form onSubmit={criar} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-6">
        <h2 className="font-medium md:col-span-6">Novo usuário</h2>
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
        <Campo rotulo="WhatsApp (opcional)" inputMode="tel" placeholder="(41) 99999-0000" value={novo.whatsapp} onChange={(e) => setNovo({ ...novo, whatsapp: e.target.value })} erro={campos.whatsapp} />
        <div className="flex items-end">
          <Botao className="w-full">Adicionar</Botao>
        </div>
      </form>
    </>
  );
}
