'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Cabecalho, Selo } from '@/components/ui';
import { api } from '@/lib/api';

const NOTAS: Record<string, { titulo: string; nome: string; usoEm: string; precisa: string[] }> = {
  nfse: {
    titulo: 'NFS-e',
    nome: 'Nota fiscal de serviço eletrônica',
    usoEm: 'Emitida a partir da OS ou do contrato (mão de obra, suporte, mensalidade).',
    precisa: ['Certificado digital A1 da empresa', 'Inscrição municipal e código de serviço de cada serviço cadastrado', 'Escolha do emissor (padrão nacional da NFS-e ou o da prefeitura)'],
  },
  nfe: {
    titulo: 'NF-e',
    nome: 'Nota fiscal eletrônica de produtos',
    usoEm: 'Emitida a partir do pedido de venda ou da OS que tem produtos/peças.',
    precisa: ['Certificado digital A1 da empresa', 'Inscrição estadual e regime tributário', 'NCM de cada produto cadastrado'],
  },
  nfce: {
    titulo: 'NFC-e',
    nome: 'Nota fiscal de consumidor (cupom)',
    usoEm: 'Venda no balcão para consumidor final.',
    precisa: ['Certificado digital A1 da empresa', 'CSC (código de segurança do contribuinte) da Sefaz', 'Inscrição estadual'],
  },
};

/** Telas do menu Fiscal: por enquanto explicam o que cada nota vai fazer e o que falta para ligar. */
export default function Fiscal() {
  const { tipo } = useParams<{ tipo: string }>();
  const n = NOTAS[tipo] ?? NOTAS.nfse;
  const [origem, setOrigem] = useState<{ os?: string; numero?: number } | null>(null);

  useEffect(() => {
    const os = new URLSearchParams(window.location.search).get('os');
    if (os) api(`/ordens-servico/${os}`).then((o) => setOrigem({ os, numero: o.numero })).catch(() => undefined);
  }, [tipo]);

  return (
    <>
      <Cabecalho titulo={n.titulo} />
      {origem && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          A emissão de {n.titulo} pela{' '}
          <Link href={`/os/${origem.os}`} className="font-medium underline">
            OS {origem.numero}
          </Link>{' '}
          vai ficar disponível aqui assim que a integração fiscal for ligada.
        </div>
      )}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">{n.nome}</h2>
          <Selo texto="Em breve" />
        </div>
        <p className="text-sm text-slate-600">{n.usoEm}</p>
        <div>
          <div className="mb-1 text-sm font-medium text-slate-700">O que vai ser preciso para ligar</div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
            {n.precisa.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-slate-500">
          Quando estiver pronta, esta tela vai listar as notas emitidas, com situação, PDF/XML e cancelamento. O estado da integração também aparece em{' '}
          <Link href="/integracoes" className="underline">
            Configurações › Integrações
          </Link>
          .
        </p>
      </section>
    </>
  );
}
