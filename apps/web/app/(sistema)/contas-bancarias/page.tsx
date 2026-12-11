'use client';

import { BarraSalvar } from '@/components/BarraSalvar';
import { FormEvent, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Aviso, Botao, Cabecalho, Campo, Selecao, Selo } from '@/components/ui';
import { api } from '@/lib/api';
import { ResultadoTeste, Teste } from '@/components/ResultadoTeste';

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
    <div className="mt-3 grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-3 md:grid-cols-4">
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

type CampoApi = { chave: string; rotulo: string; tipo: 'texto' | 'segredo' | 'pem'; ajuda?: string; obrigatorio: boolean };
type Banco = { provedor: string; nome: string; integrado: boolean; comoObter: string; documentacao?: string; campos: CampoApi[] };
const NOMES: Record<string, string> = { CORA: 'Cora', C6: 'C6 Bank', SIMULADO: 'Simulado (testes)', MANUAL: 'Manual (sem integração)' };

/** Campo de credencial: nunca mostra o valor guardado, só se já está preenchido. */
function CampoCredencial({ c, preenchido, valor, mudar }: { c: CampoApi; preenchido: boolean; valor: string; mudar: (v: string) => void }) {
  const dica = preenchido ? 'Já cadastrado. Deixe em branco para manter.' : c.ajuda;
  if (c.tipo === 'pem')
    return (
      <label className="block text-sm md:col-span-2">
        <span className="mb-1 flex flex-wrap items-center gap-2 font-medium text-slate-700">
          {c.rotulo} {preenchido && <Selo texto="cadastrado" cor="verde" />}
        </span>
        <textarea
          rows={4}
          spellCheck={false}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-marca focus:ring-2 focus:ring-marca/20"
          placeholder={preenchido ? 'Já cadastrado. Cole um novo só se for trocar.' : '-----BEGIN ...-----'}
          value={valor}
          onChange={(e) => mudar(e.target.value)}
        />
        <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          ou escolha o arquivo:
          <input
            type="file"
            accept=".pem,.crt,.cer,.key,.txt"
            className="min-w-0 max-w-full text-xs"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) mudar(await f.text());
            }}
          />
        </span>
      </label>
    );
  return (
    <label className="block text-sm">
      <span className="mb-1 flex flex-wrap items-center gap-2 font-medium text-slate-700">
        {c.rotulo} {preenchido && <Selo texto="cadastrado" cor="verde" />}
      </span>
      <input
        type={c.tipo === 'segredo' ? 'password' : 'text'}
        autoComplete="off"
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20"
        placeholder={preenchido ? '••••••••' : ''}
        value={valor}
        onChange={(e) => mudar(e.target.value)}
      />
      {dica && <span className="mt-1 block text-xs text-slate-500">{dica}</span>}
    </label>
  );
}

/** Resultado do "Testar conexão", etapa por etapa. */
/** Dados da conta e configuração da API do banco. */
function EditarConta({ c, bancos, alterar, fechar }: { c: any; bancos: Banco[]; alterar: (id: string, corpo: object) => Promise<boolean>; fechar: () => void }) {
  const [f, setF] = useState({
    nome: c.nome,
    provedor: c.provedor,
    agencia: c.agencia ?? '',
    conta: c.conta ?? '',
    ambiente: c.ambiente,
    multaPercentual: String(Number(c.multaPercentual)),
    jurosMesPercentual: String(Number(c.jurosMesPercentual)),
  });
  const [cred, setCred] = useState<Record<string, string>>({});
  const banco = bancos.find((b) => b.provedor === f.provedor);
  const mesmoBanco = f.provedor === c.provedor;
  const preenchidos: string[] = mesmoBanco ? c.credenciaisPreenchidas ?? [] : [];

  async function salvar(e: FormEvent) {
    e.preventDefault();
    const credenciais = Object.fromEntries(Object.entries(cred).filter(([, v]) => v.trim()));
    if (!mesmoBanco && c.credenciaisPreenchidas?.length && !confirm('Trocar de banco apaga as credenciais do banco anterior. Continuar?')) return;
    const ok = await alterar(c.id, { ...f, agencia: f.agencia || null, conta: f.conta || null, ...(Object.keys(credenciais).length ? { credenciais } : {}) });
    if (ok) fechar();
  }

  return (
    <form onSubmit={salvar} className="mt-3 grid grid-cols-1 gap-3 rounded-lg bg-slate-50 p-3 md:grid-cols-4">
      <h3 className="font-medium md:col-span-4">Dados da conta</h3>
      <Campo rotulo="Nome" required value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} />
      <Selecao rotulo="Banco" value={f.provedor} onChange={(e) => setF({ ...f, provedor: e.target.value })}>
        {bancos.map((b) => (
          <option key={b.provedor} value={b.provedor}>
            {b.nome}
          </option>
        ))}
      </Selecao>
      <Campo rotulo="Agência" inputMode="numeric" maxLength={10} value={f.agencia} onChange={(e) => setF({ ...f, agencia: e.target.value })} />
      <Campo rotulo="Conta (com dígito)" maxLength={20} value={f.conta} onChange={(e) => setF({ ...f, conta: e.target.value })} />
      <Campo rotulo="Multa (%)" inputMode="decimal" value={f.multaPercentual} onChange={(e) => setF({ ...f, multaPercentual: e.target.value })} />
      <Campo rotulo="Juros ao mês (%)" inputMode="decimal" value={f.jurosMesPercentual} onChange={(e) => setF({ ...f, jurosMesPercentual: e.target.value })} />

      {banco && banco.campos.length > 0 && (
        <>
          <h3 className="mt-2 font-medium md:col-span-4">Configuração da API do {banco.nome}</h3>
          <Selecao rotulo="Ambiente" value={f.ambiente} onChange={(e) => setF({ ...f, ambiente: e.target.value })}>
            <option value="homologacao">Homologação (testes do banco)</option>
            <option value="producao">Produção (cobrança de verdade)</option>
          </Selecao>
          <p className="text-xs text-slate-600 md:col-span-3 md:self-end">
            {banco.comoObter}{' '}
            {banco.documentacao && (
              <a href={banco.documentacao} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-marca underline">
                Documentação <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </p>
          {banco.campos.map((cp) => (
            <CampoCredencial key={cp.chave} c={cp} preenchido={preenchidos.includes(cp.chave)} valor={cred[cp.chave] ?? ''} mudar={(v) => setCred({ ...cred, [cp.chave]: v })} />
          ))}
          <p className="text-xs text-slate-500 md:col-span-4">
            As credenciais ficam guardadas com criptografia e nunca são mostradas de volta, nem para o administrador. Homologação e produção usam credenciais diferentes: ao trocar o
            ambiente, cole as do novo.
          </p>
        </>
      )}
      {banco && banco.campos.length === 0 && <p className="text-xs text-slate-600 md:col-span-4">{banco.comoObter}</p>}
      <div className="md:col-span-4">
        <BarraSalvar embutida>
          <Botao type="button" variante="secundario" onClick={fechar}>
            Voltar
          </Botao>
          <Botao>Salvar</Botao>
        </BarraSalvar>
      </div>
    </form>
  );
}

export default function ContasBancarias() {
  const [contas, setContas] = useState<any[]>([]);
  const [bancos, setBancos] = useState<Banco[]>([]);
  const [nova, setNova] = useState({ nome: '', provedor: 'CORA' });
  const [editando, setEditando] = useState<string | null>(null);
  const [testes, setTestes] = useState<Record<string, 'testando' | 'avisos' | undefined>>({});
  const [resultado, setResultado] = useState<{ conta: string; teste: Teste; titulo?: string } | null>(null);
  const [erro, setErro] = useState('');
  const carregar = () => api('/contas-bancarias').then(setContas);
  useEffect(() => {
    carregar();
    api('/contas-bancarias/bancos').then(setBancos);
  }, []);

  async function criar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    try {
      const c = await api('/contas-bancarias', { metodo: 'POST', corpo: nova });
      setNova({ ...nova, nome: '' });
      await carregar();
      setEditando(c.id); // já abre para preencher agência, conta e a API
    } catch (e: any) {
      setErro(e.message);
    }
  }
  const alterar = async (id: string, corpo: object) => {
    setErro('');
    try {
      await api(`/contas-bancarias/${id}`, { metodo: 'PATCH', corpo });
      setResultado(null);
      carregar();
      return true;
    } catch (e: any) {
      setErro(e.message);
      return false;
    }
  };
  async function testar(id: string) {
    setTestes((t) => ({ ...t, [id]: 'testando' }));
    try {
      const r = await api(`/contas-bancarias/${id}/testar`, { metodo: 'POST' });
      setResultado({ conta: contas.find((c) => c.id === id)?.nome ?? 'conta', teste: r });
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setTestes((t) => ({ ...t, [id]: undefined }));
    }
  }

  /** Cadastra na Cora o endereço que recebe os avisos de boleto pago/cancelado. */
  async function ligarAvisos(id: string) {
    setTestes((t) => ({ ...t, [id]: 'avisos' }));
    try {
      const r = await api(`/contas-bancarias/${id}/ligar-avisos`, { metodo: 'POST', corpo: { origem: window.location.origin } });
      setResultado({ conta: contas.find((c) => c.id === id)?.nome ?? 'conta', teste: r, titulo: 'Avisos de pagamento' });
    } catch (e: any) {
      setResultado({ conta: contas.find((c) => c.id === id)?.nome ?? 'conta', titulo: 'Avisos de pagamento', teste: { ok: false, etapas: [{ nome: 'Avisos de pagamento', ok: false, detalhe: e.message }] } });
    } finally {
      setTestes((t) => ({ ...t, [id]: undefined }));
    }
  }

  return (
    <>
      <Cabecalho titulo="Contas bancárias e Pix" />
      <p className="mb-4 text-sm text-slate-600">
        Cadastre aqui os bancos da empresa, com agência, conta e a configuração da API (Cora, C6). A conta padrão cobra todos os clientes; para cobrar um cliente ou contrato por outro banco,
        escolha o banco no cadastro dele, ou na hora de emitir. A chave Pix da conta gera o QR code de Pix na OS e no pedido.
      </p>
      <Aviso>{erro}</Aviso>
      <ResultadoTeste titulo={`${resultado?.titulo ?? 'Teste da conta'} · ${resultado?.conta ?? ''}`} teste={resultado?.teste} aoFechar={() => setResultado(null)} />
      <div className="my-4 space-y-3">
        {contas.map((c) => {
          const banco = bancos.find((b) => b.provedor === c.provedor);
          const temApi = !!banco?.campos.length;
          const teste = testes[c.id];
          return (
            <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-medium">
                  {c.nome} <span className="text-sm text-slate-500">· {NOMES[c.provedor]}</span> {c.padrao && <Selo texto="Padrão" cor="azul" />}{' '}
                  {!c.ativo && <Selo texto="Inativa" />}{' '}
                  {temApi && <Selo texto={c.credenciaisConfiguradas ? 'API configurada' : 'API pendente'} cor={c.credenciaisConfiguradas ? 'verde' : 'vermelho'} />}
                </div>
                <div className="flex flex-wrap gap-3 text-sm">
                  {editando !== c.id && (
                    <button className="text-marca underline" onClick={() => setEditando(c.id)}>
                      {temApi ? 'Editar dados e API' : 'Editar dados'}
                    </button>
                  )}
                  {temApi && (
                    <button className="text-marca underline disabled:opacity-50" disabled={teste === 'testando'} onClick={() => testar(c.id)}>
                      {teste === 'testando' ? 'Testando...' : 'Testar conexão'}
                    </button>
                  )}
                  {c.provedor === 'CORA' && c.credenciaisConfiguradas && (
                    <button className="text-marca underline disabled:opacity-50" disabled={teste === 'avisos'} onClick={() => ligarAvisos(c.id)}>
                      {teste === 'avisos' ? 'Ligando...' : 'Ligar avisos de pagamento'}
                    </button>
                  )}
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
                {c.agencia || c.conta ? `Ag. ${c.agencia ?? '-'} · conta ${c.conta ?? '-'} · ` : ''}
                Multa {Number(c.multaPercentual).toLocaleString('pt-BR')}% · juros {Number(c.jurosMesPercentual).toLocaleString('pt-BR')}% ao mês
                {temApi && ` · ${c.ambiente === 'producao' ? 'produção' : 'homologação'}`}
              </div>
              {temApi && (
                <div className="mt-1 break-all text-xs text-slate-500">
                  Endereço do webhook para cadastrar no banco: <code>{typeof window !== 'undefined' ? window.location.origin : ''}{c.webhookCaminho}</code>
                </div>
              )}
              {editando === c.id && <EditarConta c={c} bancos={bancos} alterar={alterar} fechar={() => setEditando(null)} />}
              <PixConta c={c} alterar={alterar} />
            </div>
          );
        })}
      </div>
      <form onSubmit={criar} className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-3">
        <h2 className="font-medium md:col-span-3">Nova conta</h2>
        <Campo rotulo="Nome" required value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} placeholder="Ex.: Cora principal" />
        <Selecao rotulo="Banco" value={nova.provedor} onChange={(e) => setNova({ ...nova, provedor: e.target.value })}>
          {(bancos.length ? bancos.map((b) => [b.provedor, b.nome]) : Object.entries(NOMES)).map(([v, r]) => (
            <option key={v} value={v}>
              {r}
            </option>
          ))}
        </Selecao>
        <div className="flex items-end">
          <Botao className="w-full">Adicionar</Botao>
        </div>
        <p className="text-xs text-slate-500 md:col-span-3">Depois de adicionar, preencha agência, conta e a configuração da API do banco.</p>
      </form>
    </>
  );
}
