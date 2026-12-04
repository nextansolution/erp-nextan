import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { config } from '../config';
import * as schema from './schema';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

@Injectable()
export class DbService implements OnModuleDestroy {
  readonly pool = new Pool({ connectionString: config.databaseUrl, max: 10 });
  /** Acesso sem empresa definida: só enxerga tabelas sem RLS (usuarios). */
  readonly db: Db = drizzle(this.pool, { schema });

  /**
   * Executa `fn` numa transação "presa" à empresa: o Postgres (RLS) só deixa
   * ler e gravar linhas com esse empresa_id. Todo acesso a dados de negócio passa por aqui.
   */
  comEmpresa<T>(empresaId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.empresa_id', ${empresaId}, true)`);
      return fn(tx);
    });
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
