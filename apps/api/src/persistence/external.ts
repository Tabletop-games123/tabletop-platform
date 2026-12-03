import { RedisSessionStore } from '../auth/session';
import { createDb, createPool, ensureSchema, PostgresMatchRepository } from '../db/client';
import { PostgresUserStore } from '../db/users';
import { createRedis, createRedisStore } from '../redis/client';
import { PostgresCommentStore, PostgresFriendStore } from '../social/postgres';
import { PostgresAdminStore } from '../admin/store';
import type { Persistence } from './memory';

export async function externalPersistence(
  config: {
    redisUrl: string;
    databaseUrl: string;
    sessionTtlSeconds: number;
    roomTtlSeconds: number;
  },
): Promise<Persistence> {
  const redis = createRedis(config.redisUrl);
  await redis.connect();
  await redis.ping();

  const pool = createPool(config.databaseUrl);
  await ensureSchema(pool);

  const store = createRedisStore(redis, config.roomTtlSeconds);

  return {
    mode: 'redis+postgres',
    snapshots: store.snapshots,
    matches: new PostgresMatchRepository(createDb(pool)),
    chat: store,
    actions: store,
    outbox: store,
    publicRooms: store,
    sessions: new RedisSessionStore(redis, config.sessionTtlSeconds),
    users: new PostgresUserStore(createDb(pool)),
    comments: new PostgresCommentStore(createDb(pool)),
    friends: new PostgresFriendStore(createDb(pool)),
    admin: new PostgresAdminStore(createDb(pool)),
    async health() {
      const [redisOk, postgresOk] = await Promise.all([
        redis.ping().then(() => true).catch(() => false),
        pool.query('SELECT 1').then(() => true).catch(() => false),
      ]);
      return { ok: redisOk && postgresOk, redis: redisOk, postgres: postgresOk };
    },
    async close() {
      await Promise.all([
        store.close().catch(() => undefined),
        pool.end().catch(() => undefined),
      ]);
    },
  };
}
