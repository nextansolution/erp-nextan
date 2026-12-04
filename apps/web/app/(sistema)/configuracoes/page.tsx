'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Campo, Selecao, Selo } from '@/components/ui';
import { api } from '@/lib/api';

const NOMES: Record<string, string> = { CORA: 'Cora', C6: 'C6 Bank', SIMULADO: 'Simulado (testes)', MANUAL: 'Manual (sem integração)' };

export default function ContasBancarias() {
  const [contas, setContas] = useState<any[]>([]);
  const [nova, setNova] = useState({ nome: '', provedor: 'SIMULADO', multaPercentual: '2', jurosMesPercentual: '1' });
  const [erro, setErro] = useState('');
  const carregar = () => api('/contas-bancarias').then(setContas);
  useEffect(() => {
    carregar();
  }, []);

  async function criar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    try {
      await api('/contas-bancarias', { metodo: 'POST', corpo: nova });
      setNova({ ...nova, nome: '' });
      carregar();
    } catch (e: any) {
      setErro(e.message);
    }
  }
  const alterar = async (id: string, corpo: object) => {
    setErro('');
    try {
      await api(`/contas-bancarias/${id}`, { metodo: 'PATCH', corpo });
      carregar();
    } catch (e: any) {
      setErro(e.message);
    }
  };

  return (
    <>
      <Cabecalho titulo="Contas bancárias de cobrança" />
      <p className="mb-4 text-sm text-slate-600">
        A conta padrão cobra todos os clientes. Para cobrar um cliente ou contrato por outro banco, escolha o banco no cadastro dele, ou na hora de emitir.
      </p>
      <Aviso>{erro}</Aviso>
      <div className="my-4 space-y-3">
        {contas.map((c) => (
          <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-medium">
                {c.nome} <span className="text-sm text-slate-500">· {NOMES[c.provedor]}</span> {c.padrao && <Selo texto="Padrão" cor="azul" />}{' '}
                {!c.ativo && <Selo texto="Inativa" />}
              </div>
              <div className="flex gap-2 text-sm">
                {!c.padrao && c.ativo && (
                  <button className="text-marca underline" onClick={() => alterar(c.id, { padrao: true })}>
                    Tornar padrão
                  </button>
                )}
                <button className="text-marca underline" onClick={() => alterar(c.id, { ativo: !c.ativo })}>
                  {c.ativo ? 'Desativar' : 'Reativar'}
                </button>
              </div>
            </div>
            <div className="mt-2 text-xs text-slate-500">
              Multa {Number(c.multaPercentual).toLocaleString('pt-BR')}% · juros {Number(c.jurosMesPercentual).toLocaleString('pt-BR')}% ao mês · {c.ambiente === 'producao' ? 'produção' : 'homologação'} · credenciais {c.credenciaisConfiguradas ? 'configuradas' : 'pendentes'}
            </div>
            <div className="mt-1 break-all text-xs text-slate-500">
              Endereço do webhook para cadastrar no banco: <code>{typeof window !== 'undefined' ? window.location.origin : ''}{c.webhookCaminho}</code>
            </div>
          </div>
        ))}
      </div>
      <form onSubmit={criar} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-5">
        <h2 className="font-medium md:col-span-5">Nova conta</h2>
        <Campo rotulo="Nome" required value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} placeholder="Ex.: Cora principal" />
        <Selecao rotulo="Banco" value={nova.provedor} onChange={(e) => setNova({ ...nova, provedor: e.target.value })}>
          {Object.entries(NOMES).map(([v, r]) => (
            <option key={v} value={v}>
              {r}
            </option>
          ))}
        </Selecao>
        <Campo rotulo="Multa (%)" value={nova.multaPercentual} onChange={(e) => setNova({ ...nova, multaPercentual: e.target.value })} />
        <Campo rotulo="Juros ao mês (%)" value={nova.jurosMesPercentual} onChange={(e) => setNova({ ...nova, jurosMesPercentual: e.target.value })} />
        <div className="flex items-end">
          <Botao className="w-full">Adicionar</Botao>
        </div>
        <p className="text-xs text-slate-500 md:col-span-5">As credenciais da Cora e do C6 serão configuradas aqui assim que a integração real for ligada.</p>
      </form>
    </>
  );
}
