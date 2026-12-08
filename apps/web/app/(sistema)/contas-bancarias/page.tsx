'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Campo, Selecao, Selo } from '@/components/ui';
import { api } from '@/lib/api';

/** Chave Pix da conta: é a que gera o QR code de Pix na OS e no pedido. */
function PixConta({ c, alterar }: { c: any; alterar: (id: string, corpo: object) => Promise<boolean> }) {
  const [f, setF] = useState<{ chavePix: string; pixNome: string; pixCidade: string } | null>(null);
  if (!f)
    return (
      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
        <span className="font-medium">Pix:</span>
        {c.chavePix ? (
          <span className="break-all">
            {c.chavePix}
            {c.pixNome && ` · ${c.pixNome}`}
            {c.pixCidade && ` · ${c.pixCidade}`}
          </span>
        ) : (
          <span className="text-slate-500">sem chave cadastrada</span>
        )}
        <button type="button" className="ml-auto text-marca underline" onClick={() => setF({ chavePix: c.chavePix ?? '', pixNome: c.pixNome ?? '', pixCidade: c.pixCidade ?? '' })}>
          {c.chavePix ? 'Alterar chave Pix' : 'Cadastrar chave Pix'}
        </button>
      </div>
    );
  return (
    <div className="mt-3 grid gap-3 rounded-lg bg-slate-50 p-3 md:grid-cols-4">
      <Campo rotulo="Chave Pix" className="md:col-span-2" placeholder="CNPJ, CPF, e-mail, celular ou chave aleatória" value={f.chavePix} onChange={(e) => setF({ ...f, chavePix: e.target.value })} />
      <Campo rotulo="Nome de quem recebe" maxLength={25} placeholder="Ex.: NEXTAN" value={f.pixNome} onChange={(e) => setF({ ...f, pixNome: e.target.value })} />
      <Campo rotulo="Cidade" maxLength={15} placeholder="Ex.: Campinas" value={f.pixCidade} onChange={(e) => setF({ ...f, pixCidade: e.target.value })} />
      <p className="text-xs text-slate-500 md:col-span-4">
        Nome e cidade aparecem para o cliente no app do banco ao pagar. Deixe a chave em branco para tirar o Pix desta conta.
      </p>
      <div className="flex gap-2 md:col-span-4">
        <Botao type="button" onClick={async () => (await alterar(c.id, { chavePix: f.chavePix.trim(), pixNome: f.pixNome.trim() || null, pixCidade: f.pixCidade.trim() || null })) && setF(null)}>
          Salvar Pix
        </Botao>
        <Botao type="button" variante="secundario" onClick={() => setF(null)}>
          Voltar
        </Botao>
      </div>
    </div>
  );
}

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
      return true;
    } catch (e: any) {
      setErro(e.message);
      return false;
    }
  };

  return (
    <>
      <Cabecalho titulo="Contas bancárias e Pix" />
      <p className="mb-4 text-sm text-slate-600">
        A conta padrão cobra todos os clientes. Para cobrar um cliente ou contrato por outro banco, escolha o banco no cadastro dele, ou na hora de emitir. Cadastre a chave Pix da conta para a OS e o
        pedido mostrarem o QR code de Pix com o valor (a da conta padrão é usada primeiro).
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
            <PixConta c={c} alterar={alterar} />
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
