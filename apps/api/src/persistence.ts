import { MemorySessionStore, RedisSessionStore, type SessionStore } from './auth/session';
import { createDb, createPool, ensureSchema, PostgresMatchRepository } from './db/client';
import { createRedis, createRedisStore } from './redis/client';
import {
  MemoryMatchRepository,
  MemorySnapshotStore,
  type ActionsStore,
  type ChatStore,
  type MatchRepository,
  type OutboxStore,
  type PublicRoomsStore,
  type SnapshotStore,
} from './rooms/types';

export interface Persistence {
  mode: 'redis+postgres' | 'memory';
  snapshots: SnapshotStore;
  matches: MatchRepository;
  chat: ChatStore;
  actions: ActionsStore;
  outbox: OutboxStore;
  publicRooms: PublicRoomsStore;
  sessions: SessionStore;
  close(): Promise<void>;
}

class MemoryChatStore implements ChatStore {
  private readonly rooms = new Map<string, unknown[]>();
  async appendChat(code: string, message: unknown): Promise<void> {
    const list = this.rooms.get(code) ?? [];
    list.push(message);
    if (list.length > 100) {
      list.splice(0, list.length - 100);
    }
    this.rooms.set(code, list);
  }
  async readChat(code: string): Promise<unknown[]> {
    return [...(this.rooms.get(code) ?? [])];
  }
}

class MemoryActionsStore implements ActionsStore {
  private readonly rooms = new Map<string, unknown[]>();
  async appendAction(code: string, action: unknown): Promise<void> {
    const list = this.rooms.get(code) ?? [];
    list.push(action);
    this.rooms.set(code, list);
  }
  async readActions(code: string): Promise<unknown[]> {
    return [...(this.rooms.get(code) ?? [])];
  }
  async clearActions(code: string): Promise<void> {
    this.rooms.delete(code);
  }
}

class MemoryOutboxStore implements OutboxStore {
  private readonly pending = new Map<string, string>();
  async outboxSet(matchId: string, payload: unknown): Promise<void> {
    this.pending.set(matchId, JSON.stringify(payload));
  }
  async outboxAll(): Promise<Record<string, string>> {
    return Object.fromEntries(this.pending);
  }
  async outboxDelete(matchId: string): Promise<void> {
    this.pending.delete(matchId);
  }
}

class MemoryPublicRoomsStore implements PublicRoomsStore {
  private readonly rooms = new Map<string, string>();
  async setPublicRoom(code: string, summary: unknown): Promise<void> {
    this.rooms.set(code, JSON.stringify(summary));
  }
  async removePublicRoom(code: string): Promise<void> {
    this.rooms.delete(code);
  }
  async listPublicRooms(): Promise<Record<string, string>> {
    return Object.fromEntries(this.rooms);
  }
}

function memoryPersistence(config: { sessionTtlSeconds: number }): Persistence {
  return {
    mode: 'memory',
    snapshots: new MemorySnapshotStore(),
    matches: new MemoryMatchRepository(),
    chat: new MemoryChatStore(),
    actions: new MemoryActionsStore(),
    outbox: new MemoryOutboxStore(),
    publicRooms: new MemoryPublicRoomsStore(),
    sessions: new MemorySessionStore(config.sessionTtlSeconds),
    async close() {
      return undefined;
    },
  };
}

function externalPersistence(
  config: {
    redisUrl: string;
    databaseUrl: string;
    sessionTtlSeconds: number;
    roomTtlSeconds: number;
  },
): Persistence {
  const redis = createRedis(config.redisUrl);
  const pool = createPool(config.databaseUrl);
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
    async close() {
      await Promise.all([
        store.close().catch(() => undefined),
        pool.end().catch(() => undefined),
      ]);
    },
  };
}

export interface CreatePersistenceConfig {
  persistence: 'auto' | 'memory' | 'external';
  redisUrl: string;
  databaseUrl: string;
  sessionTtlSeconds: number;
  roomTtlSeconds: number;
}

export async function createPersistence(config: CreatePersistenceConfig): Promise<Persistence> {
  if (config.persistence === 'memory') {
    return memoryPersistence(config);
  }

  try {
    const external = externalPersistence(config);
    // Проверяем доступность Redis и PostgreSQL до старта.
    const redis = createRedis(config.redisUrl);
    await redis.connect();
    await redis.ping();
    await redis.quit().catch(() => undefined);

    const pool = createPool(config.databaseUrl);
    await ensureSchema(pool);
    await pool.end().catch(() => undefined);

    return external;
  } catch (error) {
    if (config.persistence === 'external') {
      throw error;
    }
    console.warn(
      '[tabletop] Redis/Postgres недоступны, откат в память:',
      error instanceof Error ? error.message : error,
    );
    return memoryPersistence(config);
  }
}
