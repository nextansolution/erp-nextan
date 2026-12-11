'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { quandoEmail, situacaoEmail } from '@/lib/emails';
import { Selo } from './ui';

/** E-mails que saíram desta OS, com a situação (aberto, voltou…). */
export function EmailsDaOs({ osId, versao = 0 }: { osId: string; versao?: number }) {
  const [itens, setItens] = useState<any[] | null>(null);
  useEffect(() => {
    api(`/mensagens/enviadas?osId=${osId}`)
      .then((r) => setItens(r.itens))
      .catch(() => setItens([]));
  }, [osId, versao]);

  if (!itens) return null;
  if (!itens.length) return <p className="text-sm text-slate-500">Esta OS ainda não foi enviada por e-mail. Use Ações › Enviar por e-mail na lista de OS.</p>;
  return (
    <ul className="divide-y text-sm">
      {itens.map((m) => {
        const s = situacaoEmail(m);
        return (
          <li key={m.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="break-all">
                {quandoEmail(m.criadoEm)} · para {m.para || '—'}
              </div>
              <div className="text-xs text-slate-500">por {m.autor ?? 'Automático'}</div>
            </div>
            <div className="sm:text-right">
              <Selo texto={s.texto} cor={s.cor} />
              {s.detalhe && <div className="mt-1 max-w-xs break-words text-xs text-slate-500">{s.detalhe}</div>}
            </div>
          </li>
        );
      })}
      <li className="pt-2">
        <Link href="/email/enviados" className="text-xs text-marca underline">
          Ver todos os e-mails enviados
        </Link>
      </li>
    </ul>
  );
}
