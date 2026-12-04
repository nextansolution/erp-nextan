import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import path from 'node:path';

/** Roda as migrações com o usuário dono do banco (MIGRATION_DATABASE_URL). */
export async function rodarMigracoes(url = process.env.MIGRATION_DATABASE_URL) {
  if (!url) throw new Error('MIGRATION_DATABASE_URL não definida');
  const pool = new Pool({ connectionString: url });
  try {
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
