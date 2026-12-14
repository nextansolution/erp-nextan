'use client';

import { CalendarDays, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { QrPix } from '@/components/QrPix';
import { Campo, Selecao } from '@/components/ui';
import { formatarMoeda } from '@/lib/api';
import { dataCurta, datasDoMeio, dividirValor, FORMAS, hojeIso, MeioPagamento, somarDias } from '@/lib/pagamento';

const CALENDARIO = 'calendario';

/** Texto que sai na impressão quando as datas foram escolhidas no calendário. */
export const resumoDatas = (datas: string[]) => (datas.length ? `${datas.length}x: ${[...datas].sort().map(dataCurta).join(', ')}` : '');

/** Lista de parcelas com a data de cada uma (calendário) e o valor já dividido. */
export function EditorDatas({ datas, total, aoMudar, travado = false }: { datas: string[]; total: number; aoMudar: (d: string[]) => void; travado?: boolean }) {
  const valores = dividirValor(total, datas.length);
  return (
    <div className="space-y-2">
      {datas.map((d, k) => (
        <div key={k} className="flex items-end gap-2">
          <span className="w-8 pb-2 text-sm text-slate-500">{k + 1}ª</span>
          <Campo
            rotulo={`Vencimento da ${k + 1}ª parcela`}
            classeRotulo="sr-only"
            type="date"
            className="flex-1 md:max-w-48"
            disabled={travado}
            value={d}
            onChange={(e) => aoMudar(datas.map((x, i) => (i === k ? e.target.value : x)))}
          />
          <span className="w-28 pb-2 text-right text-sm">{formatarMoeda(String(valores[k] ?? 0))}</span>
          {!travado && datas.length > 1 && (
            <button type="button" aria-label={`Tirar a ${k + 1}ª parcela`} className="rounded p-2 text-slate-400 hover:bg-slate-100 hover:text-red-600" onClick={() => aoMudar(datas.filter((_, i) => i !== k))}>
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      ))}
      {!travado && datas.length < 60 && (
        <button
          type="button"
          className="inline-flex items-center gap-1 text-sm text-marca underline"
          onClick={() => aoMudar([...datas, somarDias([...datas].sort().pop() ?? hojeIso(), datas.length ? 30 : 0)])}
        >
          <Plus className="h-4 w-4" aria-hidden /> Adicionar parcela
        </button>
      )}
    </div>
  );
}

/** Prévia das parcelas de um meio (datas contadas de hoje, só para conferir). */
function PreviaMeio({ meio, total }: { meio: MeioPagamento; total: number }) {
  const datas = datasDoMeio(meio.dias);
  const valores = dividirValor(total, datas.length);
  return (
    <div className="rounded-lg bg-slate-50 p-3 text-sm">
      <p className="mb-1 text-xs text-slate-500">
        {FORMAS[meio.forma] ?? meio.forma} · {datas.length}x · se faturar hoje:
      </p>
      <ul className="space-y-0.5">
        {datas.map((d, k) => (
          <li key={k} className="flex justify-between gap-4">
            <span>
              {k + 1}ª · {meio.dias[k] === 0 ? 'no dia' : `${meio.dias[k]} dias`} · {dataCurta(d)}
            </span>
            <span>{formatarMoeda(String(valores[k]))}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Pagamento da OS/pedido: escolhe um meio cadastrado (as parcelas saem dele) ou marca
 * as datas no calendário. O texto que sai na impressão é preenchido sozinho, mas pode ser mudado.
 */
/** Valor que entra no Pix na hora: à vista ou a entrada (parcela do dia 0) de um meio Pix. */
export function valorPixNaHora(meio: MeioPagamento | undefined, total: number) {
  if (!meio || meio.forma !== 'PIX' || meio.dias[0] !== 0 || !(total > 0)) return 0;
  return dividirValor(total, meio.dias.length)[0];
}

export function EscolherPagamento({
  meios,
  referencia,
  meioId,
  vencimentos,
  texto,
  total,
  travado,
  admin,
  aoMudar,
}: {
  meios: MeioPagamento[];
  meioId: string;
  vencimentos: string[] | null;
  texto: string;
  total: number;
  travado: boolean;
  admin: boolean;
  /** Identificação no extrato do Pix (ex.: OS12). */
  referencia?: string;
  aoMudar: (v: { meioPagamentoId: string; vencimentos: string[] | null; condicaoPagamento: string }) => void;
}) {
  const meio = meios.find((m) => m.id === meioId);
  const opcoes = meios.filter((m) => m.ativo || m.id === meioId);
  const valor = meioId || (vencimentos ? CALENDARIO : '');

  function escolher(v: string) {
    if (v === CALENDARIO) {
      const datas = vencimentos?.length ? vencimentos : [hojeIso()];
      aoMudar({ meioPagamentoId: '', vencimentos: datas, condicaoPagamento: resumoDatas(datas) });
    } else if (v) {
      const m = meios.find((x) => x.id === v)!;
      aoMudar({ meioPagamentoId: v, vencimentos: null, condicaoPagamento: m.nome });
    } else aoMudar({ meioPagamentoId: '', vencimentos: null, condicaoPagamento: texto });
  }

  return (
    <div className="space-y-3">
      <Selecao rotulo="Meio de pagamento" disabled={travado} value={valor} onChange={(e) => escolher(e.target.value)}>
        <option value="">Não definido</option>
        {opcoes.map((m) => (
          <option key={m.id} value={m.id}>
            {m.nome}
            {m.ativo ? '' : ' (inativo)'}
          </option>
        ))}
        <option value={CALENDARIO}>Escolher as datas no calendário</option>
      </Selecao>
      {!valor && !travado && (
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-lg border border-marca/40 px-3 py-2 text-sm text-marca hover:bg-marca/5"
          onClick={() => escolher(CALENDARIO)}
        >
          <CalendarDays className="h-4 w-4" aria-hidden />
          {meios.length ? 'Nenhum meio serve? Escolher as datas no calendário' : 'Escolher as datas no calendário'}
        </button>
      )}
      {!meios.length && (
        <p className="text-xs text-slate-500">
          Nenhum meio cadastrado ainda.{' '}
          {admin ? (
            <Link href="/meios-pagamento" className="text-marca underline">
              Cadastrar em Configurações
            </Link>
          ) : (
            'Peça ao administrador para cadastrar em Configurações.'
          )}
        </p>
      )}
      {meio && <PreviaMeio meio={meio} total={total} />}
      {meio && valorPixNaHora(meio, total) > 0 && (
        <QrPix valor={valorPixNaHora(meio, total)} txid={referencia} rotulo={meio.dias.length > 1 ? 'Entrada no Pix' : 'Pix à vista'} admin={admin} />
      )}
      {valor === CALENDARIO && vencimentos && (
        <div className="rounded-lg bg-slate-50 p-3">
          <p className="mb-2 flex items-center gap-1 text-xs text-slate-500">
            <CalendarDays className="h-4 w-4" aria-hidden /> Escolha a data de cada parcela
          </p>
          <EditorDatas datas={vencimentos} total={total} travado={travado} aoMudar={(d) => aoMudar({ meioPagamentoId: '', vencimentos: d, condicaoPagamento: resumoDatas(d) })} />
        </div>
      )}
      <Campo
        rotulo="Texto na impressão"
        placeholder="Ex.: Pix à vista"
        disabled={travado}
        value={texto}
        onChange={(e) => aoMudar({ meioPagamentoId: meioId, vencimentos, condicaoPagamento: e.target.value })}
      />
    </div>
  );
}
