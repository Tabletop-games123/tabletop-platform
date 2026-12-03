import { createDb, createPool, ensureSchema, PostgresMatchRepository } from '../db/client';
import { PostgresUserStore } from '../db/users';
import { PostgresSessionStore } from '../auth/session';
import { PostgresCommentStore, PostgresFriendStore } from '../social/postgres';
import { PostgresAdminStore } from '../admin/store';
import { memoryPersistence, type Persistence } from './memory';

/**
 * Render/Neon: Postgres — источник истины, а комнаты, чат и сессии живут
 * в памяти одного инстанса. Это осознанно не использует Redis.
 */
export async function postgresPersistence(
  config: {
    databaseUrl: string;
    sessionTtlSeconds: number;
    roomTtlSeconds: number;
  },
): Promise<Persistence> {
  const pool = createPool(config.databaseUrl);
  await ensureSchema(pool);
  const db = createDb(pool);
  const memory = memoryPersistence(config);
  const sessionStore = new PostgresSessionStore(db, config.sessionTtlSeconds);

  return {
    ...memory,
    mode: 'postgres',
    sessions: sessionStore,
    matches: new PostgresMatchRepository(db),
    users: new PostgresUserStore(db),
    comments: new PostgresCommentStore(db),
    friends: new PostgresFriendStore(db),
    admin: new PostgresAdminStore(db),
    async health() {
      const ok = await pool.query('SELECT 1').then(() => true).catch(() => false);
      return { ok, postgres: ok };
    },
    async close() {
      await sessionStore.close();
      await memory.close();
      await pool.end().catch(() => undefined);
    },
  };
}
