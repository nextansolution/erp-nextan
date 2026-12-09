'use client';

export type Situacao = {
  franquia: number | null;
  usadasFranquia: number;
  saldoExtra: number;
  usadasExtra: number;
  usadasMes: number;
  bloqueado: boolean;
  renovaEm: string;
};

const numero = (n: number) => n.toLocaleString('pt-BR');
const dataBr = (d: string) => d.split('-').reverse().join('/');

/**
 * Quanto da franquia de IA do mês já foi usado. `completa` mostra a explicação
 * (tela Uso de IA); sem ela, só a linha curta do assistente, que some quando não há limite.
 */
export function BarraIa({ situacao: s, completa }: { situacao: Situacao; completa?: boolean }) {
  if (s.franquia === null) {
    return completa ? (
      <p className="text-sm text-slate-600">
        Sem limite de mensagens de IA. Usadas neste mês: <b>{numero(s.usadasMes)}</b>.
      </p>
    ) : null;
  }
  const pct = s.franquia > 0 ? Math.min(100, Math.round((s.usadasFranquia / s.franquia) * 100)) : 100;
  const cor = s.bloqueado ? 'bg-red-600' : pct >= 80 ? 'bg-amber-500' : 'fundo-marca';
  const restam = Math.max(0, s.franquia - s.usadasFranquia);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span>
          Mensagens de IA: <b>{numero(s.usadasFranquia)}</b> de {numero(s.franquia)} no mês
        </span>
        <span className="text-xs text-slate-500">renova em {dataBr(s.renovaEm)}</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-200" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Franquia de IA usada">
        <div className={`h-full rounded-full ${cor}`} style={{ width: `${pct}%` }} />
      </div>
      {s.bloqueado ? (
        <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
          A franquia de IA deste mês acabou. O assistente, o WhatsApp do ERP e a sugestão fiscal voltam em {dataBr(s.renovaEm)}. Para usar antes, contrate um pacote extra de mensagens com a NEXTAN.
        </p>
      ) : restam === 0 ? (
        <p className="text-sm text-amber-800">A franquia do mês acabou; usando o pacote extra ({numero(s.saldoExtra)} mensagens restantes).</p>
      ) : pct >= 80 ? (
        <p className="text-sm text-amber-800">
          Restam {numero(restam)} mensagens na franquia{s.saldoExtra > 0 ? `, mais ${numero(s.saldoExtra)} do pacote extra` : ''}.
        </p>
      ) : (
        completa && (
          <p className="text-sm text-slate-600">
            Restam {numero(restam)} mensagens{s.saldoExtra > 0 ? `, mais ${numero(s.saldoExtra)} do pacote extra` : ''}.
            {s.usadasExtra > 0 && ` Neste mês, ${numero(s.usadasExtra)} saíram do pacote extra.`}
          </p>
        )
      )}
    </div>
  );
}
