import { createHmac, randomBytes, randomUUID } from 'node:crypto';

import { and, eq, gt, lt } from 'drizzle-orm';
import type { SessionDTO } from '@tabletop/shared';

import type { AppConfig } from '../config';
import type { Database } from '../db/client';
import { sessions } from '../db/schema';

export interface StoredSession extends SessionDTO {
  createdAt: number;
  /** Необратимый хеш IP на момент создания/обновления сессии (только сервер). */
  ipHash?: string;
}

export interface SessionStore {
  get(token: string): Promise<StoredSession | null>;
  create(nickname: string, ipHash?: string, avatarUrl?: string): Promise<{ token: string; session: StoredSession }>;
  createAuthenticated(input: {
    playerId?: string | undefined;
    userId: string;
    nickname: string;
    ipHash?: string | undefined;
    avatarUrl?: string | undefined;
  }): Promise<{ token: string; session: StoredSession }>;
  remove(token: string): Promise<void>;
  deleteByUserId(userId: string): Promise<void>;
  close(): Promise<void>;
}

function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export class MemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, { session: StoredSession; expiresAt: number }>();

  constructor(private readonly ttlSeconds: number) {}

  async get(token: string): Promise<StoredSession | null> {
    const record = this.sessions.get(token);
    if (!record) {
      return null;
    }
    if (record.expiresAt <= Date.now()) {
      this.sessions.delete(token);
      return null;
    }
    return record.session;
  }

  async create(nickname: string, ipHash?: string, avatarUrl?: string): Promise<{ token: string; session: StoredSession }> {
    const token = newToken();
    const session: StoredSession = {
      playerId: randomUUID(),
      nickname,
      createdAt: Date.now(),
      ...(ipHash ? { ipHash } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
    };
    this.sessions.set(token, {
      session,
      expiresAt: Date.now() + this.ttlSeconds * 1000,
    });
    return { token, session };
  }

  async createAuthenticated(input: {
    playerId?: string | undefined;
    userId: string;
    nickname: string;
    ipHash?: string | undefined;
    avatarUrl?: string | undefined;
  }): Promise<{ token: string; session: StoredSession }> {
    const token = newToken();
    const session: StoredSession = {
      playerId: input.playerId ?? randomUUID(),
      nickname: input.nickname,
      userId: input.userId,
      createdAt: Date.now(),
      ...(input.ipHash ? { ipHash: input.ipHash } : {}),
      ...(input.avatarUrl ? { avatarUrl: input.avatarUrl } : {}),
    };
    this.sessions.set(token, {
      session,
      expiresAt: Date.now() + this.ttlSeconds * 1000,
    });
    return { token, session };
  }

  async remove(token: string): Promise<void> {
    this.sessions.delete(token);
  }

  async deleteByUserId(userId: string): Promise<void> {
    for (const [token, record] of this.sessions.entries()) {
      if (record.session.userId === userId) {
        this.sessions.delete(token);
      }
    }
  }

  async close(): Promise<void> {
    this.sessions.clear();
  }
}

interface RedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'EX', ttl: number): Promise<unknown>;
  del(...keys: string[]): Promise<unknown>;
  expire(key: string, ttl: number): Promise<unknown>;
  sadd?(key: string, ...members: string[]): Promise<unknown>;
  smembers?(key: string): Promise<string[]>;
  srem?(key: string, ...members: string[]): Promise<unknown>;
}

export class RedisSessionStore implements SessionStore {
  constructor(
    private readonly redis: RedisLike,
    private readonly ttlSeconds: number,
  ) {}

  private key(token: string): string {
    return `session:${token}`;
  }

  private userSessionsKey(userId: string): string {
    return `user_sessions:${userId}`;
  }

  async get(token: string): Promise<StoredSession | null> {
    const raw = await this.redis.get(this.key(token));
    if (!raw) {
      return null;
    }
    try {
      const session = JSON.parse(raw) as StoredSession;
      // Скользящее продление TTL при активности.
      await this.redis.expire(this.key(token), this.ttlSeconds);
      return session;
    } catch {
      return null;
    }
  }

  async create(nickname: string, ipHash?: string, avatarUrl?: string): Promise<{ token: string; session: StoredSession }> {
    const token = newToken();
    const session: StoredSession = {
      playerId: randomUUID(),
      nickname,
      createdAt: Date.now(),
      ...(ipHash ? { ipHash } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
    };
    await this.redis.set(this.key(token), JSON.stringify(session), 'EX', this.ttlSeconds);
    return { token, session };
  }

  async createAuthenticated(input: {
    playerId?: string | undefined;
    userId: string;
    nickname: string;
    ipHash?: string | undefined;
    avatarUrl?: string | undefined;
  }): Promise<{ token: string; session: StoredSession }> {
    const token = newToken();
    const session: StoredSession = {
      playerId: input.playerId ?? randomUUID(),
      nickname: input.nickname,
      userId: input.userId,
      createdAt: Date.now(),
      ...(input.ipHash ? { ipHash: input.ipHash } : {}),
      ...(input.avatarUrl ? { avatarUrl: input.avatarUrl } : {}),
    };
    await this.redis.set(this.key(token), JSON.stringify(session), 'EX', this.ttlSeconds);
    if (this.redis.sadd) {
      const idxKey = this.userSessionsKey(input.userId);
      await this.redis.sadd(idxKey, token);
      await this.redis.expire(idxKey, this.ttlSeconds);
    }
    return { token, session };
  }

  async remove(token: string): Promise<void> {
    if (this.redis.srem) {
      const raw = await this.redis.get(this.key(token));
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as StoredSession;
          if (parsed.userId) {
            await this.redis.srem(this.userSessionsKey(parsed.userId), token);
          }
        } catch {
          // ignore corrupted JSON
        }
      }
    }
    await this.redis.del(this.key(token));
  }

  async deleteByUserId(userId: string): Promise<void> {
    const idxKey = this.userSessionsKey(userId);
    if (this.redis.smembers) {
      const tokens = await this.redis.smembers(idxKey);
      if (tokens.length > 0) {
        await this.redis.del(...tokens.map((t) => this.key(t)));
      }
      await this.redis.del(idxKey);
    }
  }

  async close(): Promise<void> {
    return undefined;
  }
}

export class PostgresSessionStore implements SessionStore {
  private readonly cleanupTimer: NodeJS.Timeout;

  constructor(
    private readonly db: Database,
    private readonly ttlSeconds: number,
  ) {
    this.cleanupTimer = setInterval(() => {
      void this.db.delete(sessions).where(lt(sessions.expiresAt, new Date())).catch(() => undefined);
    }, 10 * 60 * 1000);
    this.cleanupTimer.unref?.();
  }

  async get(token: string): Promise<StoredSession | null> {
    const now = new Date();
    const [row] = await this.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.token, token), gt(sessions.expiresAt, now)))
      .limit(1);
    if (!row) {
      return null;
    }
    const ttlMs = this.ttlSeconds * 1000;
    if (row.expiresAt.getTime() - now.getTime() < ttlMs / 2) {
      await this.db.update(sessions)
        .set({ expiresAt: new Date(now.getTime() + ttlMs) })
        .where(eq(sessions.id, row.id));
    }
    return {
      playerId: row.playerId,
      nickname: row.nickname,
      createdAt: row.createdAt.getTime(),
      ...(row.userId ? { userId: row.userId } : {}),
      ...(row.avatarUrl ? { avatarUrl: row.avatarUrl } : {}),
      ...(row.ipHash ? { ipHash: row.ipHash } : {}),
    };
  }

  async create(nickname: string, ipHash?: string, avatarUrl?: string): Promise<{ token: string; session: StoredSession }> {
    return this.insert(randomUUID(), nickname, null, ipHash, avatarUrl);
  }

  async createAuthenticated(input: {
    playerId?: string | undefined;
    userId: string;
    nickname: string;
    ipHash?: string | undefined;
    avatarUrl?: string | undefined;
  }): Promise<{ token: string; session: StoredSession }> {
    return this.insert(
      input.playerId ?? randomUUID(),
      input.nickname,
      input.userId,
      input.ipHash,
      input.avatarUrl,
    );
  }

  async remove(token: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.token, token));
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }

  async close(): Promise<void> {
    clearInterval(this.cleanupTimer);
  }

  private async insert(
    playerId: string,
    nickname: string,
    userId: string | null,
    ipHash?: string,
    avatarUrl?: string,
  ): Promise<{ token: string; session: StoredSession }> {
    const token = newToken();
    const now = new Date();
    await this.db.insert(sessions).values({
      token,
      playerId,
      userId,
      nickname,
      avatarUrl: avatarUrl ?? null,
      ipHash: ipHash ?? null,
      expiresAt: new Date(now.getTime() + this.ttlSeconds * 1000),
    });
    return {
      token,
      session: {
        playerId,
        nickname,
        createdAt: now.getTime(),
        ...(userId ? { userId } : {}),
        ...(avatarUrl ? { avatarUrl } : {}),
        ...(ipHash ? { ipHash } : {}),
      },
    };
  }
}

export function readCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  for (const part of cookieHeader.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) {
      continue;
    }
    const key = part.slice(0, index).trim();
    if (key !== name) {
      continue;
    }
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return part.slice(index + 1).trim();
    }
  }
  return null;
}

/** Стабильный server-only хеш сессии для банов (сам токен не покидает cookie). */
export function hashSessionToken(token: string, secret: string): string {
  return createHmac('sha256', secret).update(token).digest('hex').slice(0, 32);
}

export function sessionCookieOptions(config: AppConfig) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: config.cookieSecure,
    path: '/',
    maxAge: config.sessionTtlSeconds,
  };
}
