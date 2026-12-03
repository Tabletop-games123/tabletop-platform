import { createHmac, randomBytes, randomUUID } from 'node:crypto';

import type { SessionDTO } from '@tabletop/shared';

import type { AppConfig } from '../config';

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

  async close(): Promise<void> {
    this.sessions.clear();
  }
}

interface RedisLike {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, mode: 'EX', ttl: number): Promise<unknown>;
  del(key: string): Promise<unknown>;
  expire(key: string, ttl: number): Promise<unknown>;
}

export class RedisSessionStore implements SessionStore {
  constructor(
    private readonly redis: RedisLike,
    private readonly ttlSeconds: number,
  ) {}

  private key(token: string): string {
    return `session:${token}`;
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
    return { token, session };
  }

  async remove(token: string): Promise<void> {
    await this.redis.del(this.key(token));
  }

  async close(): Promise<void> {
    return undefined;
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
