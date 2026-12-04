import { Redis } from 'ioredis';

import type { ChatMessageDTO } from '@tabletop/shared';

import { normalizeChatHistory } from '../rooms/chat';
import type { RoomSnapshot, SnapshotStore } from '../rooms/types';

const NEXT_CHAT_SEQ_SCRIPT = `
local current = tonumber(redis.call('GET', KEYS[1]) or '0')
local floor = tonumber(ARGV[1])
if current < floor then current = floor end
current = current + 1
redis.call('SET', KEYS[1], current, 'EX', ARGV[2])
return current
`;

const SAVE_SNAPSHOT_SCRIPT = `
local current = tonumber(redis.call('HGET', KEYS[1], 'revision'))
if (not current) or (current < tonumber(ARGV[1])) then
  redis.call('HSET', KEYS[1], 'revision', ARGV[1], 'payload', ARGV[2])
  redis.call('EXPIRE', KEYS[1], ARGV[3])
  return 1
end
return 0
`;

export class RedisSnapshotStore implements SnapshotStore {
  constructor(
    private readonly redis: Redis,
    private readonly ttlSeconds: number,
  ) {}

  private key(code: string): string {
    return `room:${code}:snapshot`;
  }

  async get(code: string): Promise<RoomSnapshot | null> {
    const raw = await this.redis.hget(this.key(code), 'payload');
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as RoomSnapshot;
    } catch {
      return null;
    }
  }

  async save(snapshot: RoomSnapshot, revision: number): Promise<boolean> {
    const result = await this.redis.eval(
      SAVE_SNAPSHOT_SCRIPT,
      1,
      this.key(snapshot.meta.code),
      String(revision),
      JSON.stringify(snapshot),
      String(this.ttlSeconds),
    );
    return result === 1;
  }

  async delete(code: string): Promise<void> {
    await this.redis.del(this.key(code));
  }

  async close(): Promise<void> {
    return undefined;
  }
}

export interface RedisStore {
  readonly snapshots: SnapshotStore;
  appendChat(code: string, message: ChatMessageDTO): Promise<void>;
  readChat(code: string): Promise<ChatMessageDTO[]>;
  updateChat(code: string, message: ChatMessageDTO): Promise<boolean>;
  removeClaims(code: string): Promise<string[]>;
  clearChat(code: string): Promise<void>;
  nextChatSeq(code: string, floor: number): Promise<number>;
  appendAction(code: string, action: unknown): Promise<void>;
  readActions(code: string): Promise<unknown[]>;
  clearActions(code: string): Promise<void>;
  outboxSet(matchId: string, payload: unknown): Promise<void>;
  outboxAll(): Promise<Record<string, string>>;
  outboxDelete(matchId: string): Promise<void>;
  setPublicRoom(code: string, summary: unknown): Promise<void>;
  removePublicRoom(code: string): Promise<void>;
  listPublicRooms(): Promise<Record<string, string>>;
  ping(): Promise<void>;
  close(): Promise<void>;
}

const CHAT_LIMIT = 150;

export function createRedisStore(redis: Redis, roomTtlSeconds: number): RedisStore {
  const roomTtl = roomTtlSeconds > 0 ? roomTtlSeconds : 12 * 60 * 60;
  const snapshots = new RedisSnapshotStore(redis, roomTtlSeconds);

  const chatKey = (code: string) => `room:${code}:chat`;
  const chatSeqKey = (code: string) => `room:${code}:chatseq`;
  const actionsKey = (code: string) => `room:${code}:actions`;
  const publicKey = 'rooms:public';
  const outboxKey = 'matches:pending_persist';

  return {
    snapshots,

    async appendChat(code, message) {
      await redis.multi()
        .rpush(chatKey(code), JSON.stringify(message))
        .ltrim(chatKey(code), -CHAT_LIMIT, -1)
        .expire(chatKey(code), roomTtl)
        .exec();
    },

    async readChat(code) {
      const items = await redis.lrange(chatKey(code), 0, -1);
      const parsed: unknown[] = [];
      for (const raw of items) {
        try {
          parsed.push(JSON.parse(raw));
        } catch {
          // повреждённая запись не должна ломать всю историю
        }
      }
      return normalizeChatHistory(parsed);
    },

    async updateChat(code, message) {
      const items = await redis.lrange(chatKey(code), 0, -1);
      let index = -1;
      for (let cursor = 0; cursor < items.length; cursor += 1) {
        try {
          const parsed = JSON.parse(items[cursor] as string) as { id?: string };
          if (parsed.id === message.id) {
            index = cursor;
            break;
          }
        } catch {
          // пропускаем повреждённую запись
        }
      }
      if (index === -1) {
        return false;
      }
      await redis.lset(chatKey(code), index, JSON.stringify(message));
      await redis.expire(chatKey(code), roomTtl);
      return true;
    },

    async removeClaims(code) {
      const items = await redis.lrange(chatKey(code), 0, -1);
      const keep: string[] = [];
      const removed: string[] = [];
      for (const raw of items) {
        try {
          const parsed = JSON.parse(raw) as { id?: string; kind?: string };
          if (parsed.kind === 'claim' && typeof parsed.id === 'string') {
            removed.push(parsed.id);
            continue;
          }
        } catch {
          // повреждённую запись сохраняем как есть
        }
        keep.push(raw);
      }
      if (removed.length > 0) {
        const transaction = redis.multi().del(chatKey(code));
        if (keep.length > 0) {
          transaction.rpush(chatKey(code), ...keep).expire(chatKey(code), roomTtl);
        }
        await transaction.exec();
      }
      return removed;
    },

    async clearChat(code) {
      await redis.del(chatKey(code));
    },

    async nextChatSeq(code, floor) {
      const result = await redis.eval(
        NEXT_CHAT_SEQ_SCRIPT,
        1,
        chatSeqKey(code),
        String(floor),
        String(roomTtl),
      );
      return Number(result);
    },

    async appendAction(code, action) {
      await redis.multi()
        .rpush(actionsKey(code), JSON.stringify(action))
        .ltrim(actionsKey(code), -2000, -1)
        .expire(actionsKey(code), roomTtl)
        .exec();
    },

    async readActions(code) {
      const items = await redis.lrange(actionsKey(code), 0, -1);
      return items.map((raw) => {
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          return raw;
        }
      });
    },

    async clearActions(code) {
      await redis.del(actionsKey(code));
    },

    async outboxSet(matchId, payload) {
      await redis.hset(outboxKey, matchId, JSON.stringify(payload));
    },

    async outboxAll() {
      const raw = await redis.hgetall(outboxKey);
      return raw ?? {};
    },

    async outboxDelete(matchId) {
      await redis.hdel(outboxKey, matchId);
    },

    async setPublicRoom(code, summary) {
      await redis.multi()
        .hset(publicKey, code, JSON.stringify(summary))
        .expire(publicKey, roomTtl)
        .exec();
    },

    async removePublicRoom(code) {
      await redis.hdel(publicKey, code);
    },

    async listPublicRooms() {
      const raw = await redis.hgetall(publicKey);
      return raw ?? {};
    },

    async ping() {
      await redis.ping();
    },

    async close() {
      await redis.quit().catch(() => undefined);
    },
  };
}

export function createRedis(url: string): Redis {
  return new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    enableOfflineQueue: false,
    commandTimeout: 3_000,
    connectTimeout: 5_000,
    retryStrategy: (attempt) => Math.min(attempt * 200, 3_000),
  });
}
