import { loadConfig } from '../config';
import { createPool, ensureSchema } from './client';

async function main(): Promise<void> {
  const config = loadConfig();
  const pool = createPool(config.databaseUrl);
  try {
    await ensureSchema(pool);
    console.log('[db:migrate] schema is up to date');
  } finally {
    await pool.end();
  }
}

await main();
