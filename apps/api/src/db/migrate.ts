import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import path from 'node:path';

/**
 * Garante o papel da aplicação (erp_app), SEM superusuário, para o RLS valer.
 * Só age quando APP_DB_PASSWORD está definida (servidor). Cria o papel se não existir
 * e, se já existir, acerta a senha. Assim o banco não depende de script de inicialização.
 */
async function garantirPapelApp(pool: Pool, senha: string) {
  const c = await pool.connect();
  try {
    const existe = (await c.query(`select 1 from pg_roles where rolname = 'erp_app'`)).rowCount;
    const senhaSql = c.escapeLiteral(senha);
    await c.query(existe ? `alter role erp_app with login nosuperuser password ${senhaSql}` : `create role erp_app with login nosuperuser password ${senhaSql}`);
  } finally {
    c.release();
  }
}

/** Roda as migrações com o usuário dono do banco (MIGRATION_DATABASE_URL). */
export async function rodarMigracoes(url = process.env.MIGRATION_DATABASE_URL, senhaApp = process.env.APP_DB_PASSWORD) {
  if (!url) throw new Error('MIGRATION_DATABASE_URL não definida');
  const pool = new Pool({ connectionString: url });
  try {
    if (senhaApp) await garantirPapelApp(pool, senhaApp);
    await migrate(drizzle(pool), { migrationsFolder: path.join(__dirname, '..', '..', 'drizzle') });
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  rodarMigracoes()
    .then(() => console.log('Migrações aplicadas.'))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
