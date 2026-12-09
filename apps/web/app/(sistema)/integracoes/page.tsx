'use client';

import Link from 'next/link';
import { Bot, FileText, Landmark, LucideIcon, Mail, MessageCircle, Search } from 'lucide-react';
import { ReactNode, useEffect, useState } from 'react';
import { Cabecalho, Selo } from '@/components/ui';
import { api } from '@/lib/api';

type Estado = { texto: string; cor: 'verde' | 'vermelho' | 'cinza' | 'azul' };
const LIGADO: Estado = { texto: 'Ligado', cor: 'verde' };
const PENDENTE: Estado = { texto: 'Falta configurar', cor: 'vermelho' };
const EM_BREVE: Estado = { texto: 'Em breve', cor: 'cinza' };
const NOMES_BANCO: Record<string, string> = { CORA: 'Cora', C6: 'C6 Bank', SIMULADO: 'Simulado (testes)', MANUAL: 'Manual' };

function Cartao({ icone: Icone, titulo, estado, children, href, acao }: { icone: LucideIcon; titulo: string; estado?: Estado; children: ReactNode; href?: string; acao?: string }) {
  return (
    <section className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="rounded-lg bg-marca-clara p-2 text-marca">
            <Icone className="h-5 w-5" aria-hidden />
          </span>
          <h2 className="font-medium">{titulo}</h2>
        </div>
        <span className="shrink-0 whitespace-nowrap">{estado ? <Selo texto={estado.texto} cor={estado.cor} /> : <span className="text-xs text-slate-400">verificando…</span>}</span>
      </div>
      <div className="mt-3 flex-1 text-sm text-slate-600">{children}</div>
      {href && (
        <Link href={href} className="mt-3 self-start text-sm font-medium text-marca underline">
          {acao ?? 'Configurar'}
        </Link>
      )}
    </section>
  );
}

/** Painel com todos os serviços de fora que o ERP usa (ou vai usar), e se estão ligados. */
export default function Integracoes() {
  const [bancos, setBancos] = useState<any[] | null>(null);
  const [email, setEmail] = useState<any>(undefined);
  const [ia, setIa] = useState<any>(undefined);
  const [nfse, setNfse] = useState<any>(undefined);
  const [whats, setWhats] = useState<any>(undefined);

  useEffect(() => {
    api('/contas-bancarias').then((r) => setBancos(r.filter((c: any) => c.ativo))).catch(() => setBancos([]));
    api('/email/conta').then((c) => setEmail(c ?? null)).catch(() => setEmail(null));
    api('/nfse/config').then(setNfse).catch(() => setNfse(null));
    api('/whatsapp/status').then(setWhats).catch(() => setWhats(null));
    api('/assistente/status').then(setIa).catch(() => setIa(null));
  }, []);

  const bancosReais = (bancos ?? []).filter((b) => b.provedor === 'CORA' || b.provedor === 'C6');
  const estadoBancos: Estado | undefined = bancos === null ? undefined : bancosReais.some((b) => b.credenciaisConfiguradas) ? LIGADO : PENDENTE;

  return (
    <>
      <Cabecalho titulo="Integrações" />
      <p className="mb-4 text-sm text-slate-600">Os serviços de fora que o ERP usa para cobrar, mandar mensagens e consultar dados. Cada um mostra se já está ligado.</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Cartao icone={Landmark} titulo="Bancos de cobrança (Cora, C6)" estado={estadoBancos} href="/contas-bancarias" acao="Cadastrar bancos e API">
          {bancos?.length ? (
            <ul className="space-y-1">
              {bancos.map((b) => (
                <li key={b.id} className="flex justify-between gap-2">
                  <span>
                    {b.nome} · {NOMES_BANCO[b.provedor] ?? b.provedor}
                  </span>
                  <span className={b.credenciaisConfiguradas || b.provedor === 'MANUAL' || b.provedor === 'SIMULADO' ? 'text-green-700' : 'text-red-700'}>
                    {b.provedor === 'MANUAL' ? 'sem integração' : b.provedor === 'SIMULADO' ? 'testes' : b.credenciaisConfiguradas ? 'ligado' : 'credenciais pendentes'}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            'Nenhuma conta bancária cadastrada.'
          )}
          <p className="mt-2 text-xs text-slate-500">Emite boleto e Pix e recebe o aviso de pagamento. A Cora será ligada assim que as credenciais chegarem.</p>
        </Cartao>

        <Cartao icone={Mail} titulo="E-mail da empresa" estado={email === undefined ? undefined : email ? LIGADO : PENDENTE} href="/email">
          {email ? `Enviando por ${email.endereco}${email.imapHost ? ', e lendo as respostas' : ''}.` : 'Ainda sem caixa de e-mail. Os boletos e avisos saem por ela.'}
        </Cartao>

        <Cartao
          icone={MessageCircle}
          titulo="WhatsApp"
          estado={whats === undefined ? undefined : whats?.configurado ? LIGADO : whats?.simulado ? { texto: 'Modo de testes', cor: 'azul' } : PENDENTE}
          href="/integracoes/whatsapp"
          acao={whats?.configurado ? 'Abrir' : 'Configurar e testar'}
        >
          Pela API oficial da Meta. A equipe manda despesas, cupons e pedidos de boleto por texto ou áudio, e o ERP só grava depois do Confirmar. Boletos vão só para
          clientes que aceitaram receber mensagens.
        </Cartao>

        <Cartao icone={Bot} titulo="Inteligência artificial" estado={ia === undefined ? undefined : ia?.ativo ? LIGADO : PENDENTE} href="/integracoes/ia" acao="Escolher a IA">
          {ia?.ativo
            ? `Usando: ${ia.nome}. Responde no assistente e no WhatsApp e sugere a parte fiscal. Nada é feito sem a sua confirmação.`
            : 'Escolha entre a IA gratuita do servidor (para testes) e o Claude da Anthropic (com a chave da empresa).'}
          <Link href="/uso-ia" className="mt-2 block text-sm font-medium text-marca underline">
            Ver o uso de IA e a franquia do mês
          </Link>
        </Cartao>

        <Cartao icone={Search} titulo="Consulta de CNPJ e CEP" estado={LIGADO}>
          Preenche o cadastro pela Receita (BrasilAPI, com reservas) e o endereço pelo CEP. Não precisa configurar.
        </Cartao>

        <Cartao
          icone={FileText}
          titulo="NFS-e Nacional"
          estado={nfse === undefined ? undefined : nfse?.configurada && !nfse.pendencias?.length ? LIGADO : PENDENTE}
          href="/fiscal/nfse?aba=config"
          acao="Configurar a NFS-e"
        >
          {nfse?.configurada && !nfse.pendencias?.length
            ? `Emitindo pelo padrão nacional (nfse.gov.br), em ${nfse.ambiente === 'producao' ? 'produção' : 'produção restrita (testes)'}.`
            : 'Nota de serviço pelo padrão nacional do governo. Falta enviar o certificado A1 e os dados fiscais.'}
        </Cartao>

        <Cartao icone={FileText} titulo="NF-e e NFC-e (produtos)" estado={EM_BREVE}>
          Nota de produtos pelo próprio ERP, numa próxima etapa.
        </Cartao>
      </div>
    </>
  );
}
