import { and, eq, ilike, inArray, ne, or } from 'drizzle-orm';

import {
  DEFAULT_COSMETICS,
  EMPTY_USER_STATS,
  normalizeUserStats,
  type UserCosmetics,
  type UserStats,
} from '@tabletop/shared';

import type { DiscordUserInput, ProfilePatch, StatsIncrement, UserRecord, UserStore } from '../users/types';
import { addStats, mergeCosmetics } from '../users/types';
import type { Database } from './client';
import { users } from './schema';

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function toRecord(row: typeof users.$inferSelect): UserRecord {
  return {
    id: row.id,
    discordId: row.discordId,
    discordUsername: row.discordUsername,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    cosmetics: row.cosmetics as UserCosmetics,
    stats: normalizeUserStats(row.stats as UserStats),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    isBanned: row.isBanned,
    ...(row.entitlements ? { entitlements: row.entitlements as NonNullable<UserRecord['entitlements']> } : {}),
  };
}

export class PostgresUserStore implements UserStore {
  constructor(private readonly db: Database) {}

  async getById(id: string): Promise<UserRecord | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return row ? toRecord(row) : null;
  }

  async getByIds(ids: readonly string[]): Promise<UserRecord[]> {
    if (ids.length === 0) return [];
    const rows = await this.db.select().from(users).where(inArray(users.id, [...ids]));
    return rows.map(toRecord);
  }

  async getByDiscordId(discordId: string): Promise<UserRecord | null> {
    const [row] = await this.db.select().from(users).where(eq(users.discordId, discordId)).limit(1);
    return row ? toRecord(row) : null;
  }

  async search(query: string, excludeUserId: string, limit: number): Promise<UserRecord[]> {
    const pattern = `%${query}%`;
    const rows = await this.db
      .select()
      .from(users)
      .where(and(
        ne(users.id, excludeUserId),
        or(ilike(users.displayName, pattern), ilike(users.discordUsername, pattern)),
      ))
      .limit(limit);
    return rows.map(toRecord);
  }

  async upsertDiscord(input: DiscordUserInput): Promise<UserRecord> {
    const existing = await this.getByDiscordId(input.discordId);
    const now = new Date();
    if (existing) {
      const [row] = await this.db.update(users).set({
        discordUsername: input.discordUsername,
        avatarUrl: existing.avatarUrl?.startsWith('data:image/') || existing.avatarUrl?.startsWith('/api/assets/')
          ? existing.avatarUrl
          : input.avatarUrl,
        updatedAt: now,
      }).where(eq(users.id, existing.id)).returning();
      if (!row) throw new Error('Failed to update user');
      return toRecord(row);
    }
    const [row] = await this.db.insert(users).values({
      discordId: input.discordId,
      discordUsername: input.discordUsername,
      displayName: input.displayName,
      avatarUrl: input.avatarUrl,
      cosmetics: DEFAULT_COSMETICS,
      stats: {
        ...EMPTY_USER_STATS,
        byGame: {},
      },
      updatedAt: now,
    }).returning();
    if (!row) throw new Error('Failed to create user');
    return toRecord(row);
  }

  async updateProfile(id: string, patch: ProfilePatch): Promise<UserRecord | null> {
    const current = await this.getById(id);
    if (!current) return null;
    const cosmetics = mergeCosmetics(current.cosmetics, patch);
    const [row] = await this.db.update(users).set({
      ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
      ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
      cosmetics,
      updatedAt: new Date(),
    }).where(eq(users.id, id)).returning();
    return row ? toRecord(row) : null;
  }

  async incrementStats(id: string, input: StatsIncrement): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [row] = await tx.select().from(users).where(eq(users.id, id)).for('update').limit(1);
      if (!row) return;
      const currentStats = normalizeUserStats(row.stats as UserStats);
      await tx.update(users).set({
        stats: addStats(currentStats, input),
        updatedAt: new Date(),
      }).where(eq(users.id, id));
    });
  }

  async close(): Promise<void> {
    return undefined;
  }
}
