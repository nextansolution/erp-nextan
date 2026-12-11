'use client';

import { CheckCircle2, XCircle } from 'lucide-react';
import { Dialogo } from './Dialogo';
import { Botao } from './ui';

/** Resultado de um "Testar conexão": cada etapa com ok/falhou e o detalhe. */
export type Teste = { ok: boolean; etapas: { nome: string; ok: boolean; detalhe: string }[] };

/**
 * Pop-up com o resultado do "Testar conexão" (e-mail, bancos, NFS-e, IA, WhatsApp).
 * Fica aberto até a pessoa clicar em OK, para ela ler com calma se deu certo ou o que falhou.
 */
export function ResultadoTeste({ titulo, teste, aoFechar }: { titulo: string; teste: Teste | null | undefined; aoFechar: () => void }) {
  if (!teste) return null;
  return (
    <Dialogo titulo={titulo} aoFechar={aoFechar}>
      <div className={`mb-3 flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${teste.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800'}`}>
        {teste.ok ? <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden /> : <XCircle className="h-5 w-5 shrink-0" aria-hidden />}
        {teste.ok ? 'Conexão funcionando.' : 'A conexão não funcionou. Veja abaixo o que falhou.'}
      </div>
      <ul className="space-y-2 text-sm">
        {teste.etapas.map((e) => (
          <li key={e.nome} className="flex gap-2">
            {e.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-label="ok" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-label="falhou" />}
            <span className="min-w-0 break-words">
              <span className="font-medium">{e.nome}:</span> {e.detalhe}
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex justify-end">
        <Botao type="button" onClick={aoFechar}>
          OK
        </Botao>
      </div>
    </Dialogo>
  );
}
