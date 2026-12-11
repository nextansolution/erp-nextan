'use client';

import Link from 'next/link';
import { Cabecalho, Selo } from '@/components/ui';

const RECURSOS = [
  'Funil de vendas: oportunidades em etapas (contato, proposta, negociação, ganho, perdido), arrastando de uma etapa para outra, também no celular.',
  'Próximos passos: tarefas e lembretes de retorno para cada cliente ou oportunidade, com aviso na Agenda e no WhatsApp da equipe.',
  'Histórico único do cliente: e-mails, WhatsApp, OS, pedidos, contratos e cobranças numa linha do tempo só.',
  'Proposta virando pedido, OS ou contrato com um clique quando a venda é ganha.',
  'Assistente com IA: resumo do cliente, sugestão do próximo passo e rascunho de mensagem (enviado só depois da sua confirmação).',
  'Relatórios de vendas: valor em negociação, taxa de conversão e motivo das perdas.',
];

/** Tela do CRM: por enquanto explica o que o módulo vai fazer. */
export default function Crm() {
  return (
    <>
      <Cabecalho titulo="CRM" />
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Relacionamento com clientes e vendas</h2>
          <Selo texto="Em breve" />
        </div>
        <p className="text-sm text-slate-600">
          O CRM vai acompanhar cada venda desde o primeiro contato até o fechamento, usando o mesmo cadastro de clientes do ERP.
        </p>
        <div>
          <div className="mb-1 text-sm font-medium text-slate-700">O que vai ter</div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
            {RECURSOS.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-slate-500">
          Enquanto isso, o histórico de cada cliente continua em{' '}
          <Link href="/pessoas?papel=cliente" className="underline">
            Clientes
          </Link>
          .
        </p>
      </section>
    </>
  );
}
