import { Injectable, Logger } from '@nestjs/common';
import { and, eq, gte, lte } from 'drizzle-orm';
import { config } from '../config';
import { Data, somarMeses } from '../common/datas';
import { DbService } from '../db/db.service';
import { indicesMensais } from '../db/schema';

export type Indice = 'IPCA' | 'IGPM';
const SERIE: Record<Indice, number> = { IPCA: 433, IGPM: 189 };

const br = (d: Data) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/**
 * Variações mensais do IPCA e do IGP-M. Busca no Banco Central (SGS) só os meses
 * que ainda não temos e guarda na tabela indices_mensais.
 */
@Injectable()
export class IndicesService {
  private readonly log = new Logger('Índices');

  constructor(private readonly dbs: DbService) {}

  /** Meses publicados (dia 1) com a variação %, entre `de` e `ate`. */
  async meses(indice: Indice, de: Data, ate: Data): Promise<Map<Data, string>> {
    const ler = async () => {
      const linhas = await this.dbs.db
        .select()
        .from(indicesMensais)
        .where(and(eq(indicesMensais.indice, indice), gte(indicesMensais.mes, de), lte(indicesMensais.mes, ate)));
      return new Map(linhas.map((l) => [l.mes, l.percentual]));
    };
    let mapa = await ler();
    const esperados = Math.round((Number(ate.slice(0, 4)) - Number(de.slice(0, 4))) * 12 + Number(ate.slice(5, 7)) - Number(de.slice(5, 7))) + 1;
    if (mapa.size < esperados) {
      try {
        await this.atualizar(indice, de, ate);
        mapa = await ler();
      } catch (e: any) {
        this.log.warn(`Não consegui buscar ${indice} no Banco Central: ${e.message}`);
      }
    }
    return mapa;
  }

  /** Baixa a série do Banco Central e guarda os meses novos. */
  async atualizar(indice: Indice, de: Data, ate: Data) {
    const url = `${config.bcbUrl}/bcdata.sgs.${SERIE[indice]}/dados?formato=json&dataInicial=${br(de)}&dataFinal=${br(somarMeses(ate, 1))}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const dados = (await r.json()) as { data: string; valor: string }[];
    const linhas = dados
      .filter((d) => /^\d{2}\/\d{2}\/\d{4}$/.test(d.data) && d.valor !== '')
      .map((d) => ({ indice, mes: `${d.data.slice(6, 10)}-${d.data.slice(3, 5)}-01`, percentual: Number(String(d.valor).replace(',', '.')).toFixed(4) }));
    if (linhas.length) await this.dbs.db.insert(indicesMensais).values(linhas).onConflictDoNothing();
    return linhas.length;
  }
}
