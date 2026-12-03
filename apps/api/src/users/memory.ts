import { randomUUID } from 'node:crypto';

import {
  DEFAULT_COSMETICS,
  EMPTY_USER_STATS,
} from '@tabletop/shared';

import type { DiscordUserInput, ProfilePatch, StatsIncrement, UserRecord, UserStore } from './types';
import { addStats, mergeCosmetics } from './types';

export class MemoryUserStore implements UserStore {
  private readonly users = new Map<string, UserRecord>();

  async getById(id: string): Promise<UserRecord | null> {
    return this.users.get(id) ?? null;
  }

  async getByIds(ids: readonly string[]): Promise<UserRecord[]> {
    return ids.map((id) => this.users.get(id)).filter((user): user is UserRecord => Boolean(user));
  }

  async getByDiscordId(discordId: string): Promise<UserRecord | null> {
    return [...this.users.values()].find((user) => user.discordId === discordId) ?? null;
  }

  async search(query: string, excludeUserId: string, limit: number): Promise<UserRecord[]> {
    const needle = query.toLocaleLowerCase('ru-RU');
    return [...this.users.values()]
      .filter((user) => user.id !== excludeUserId)
      .filter((user) => (
        user.displayName.toLocaleLowerCase('ru-RU').includes(needle)
        || user.discordUsername.toLocaleLowerCase('ru-RU').includes(needle)
      ))
      .slice(0, limit);
  }

  async upsertDiscord(input: DiscordUserInput): Promise<UserRecord> {
    const existing = await this.getByDiscordId(input.discordId);
    const now = new Date().toISOString();
    if (existing) {
      const updated: UserRecord = {
        ...existing,
        discordUsername: input.discordUsername,
        avatarUrl: existing.avatarUrl?.startsWith('data:image/') ? existing.avatarUrl : input.avatarUrl,
        updatedAt: now,
      };
      this.users.set(updated.id, updated);
      return updated;
    }
    const created: UserRecord = {
      id: randomUUID(),
      discordId: input.discordId,
      discordUsername: input.discordUsername,
      displayName: input.displayName,
      avatarUrl: input.avatarUrl,
      cosmetics: { ...DEFAULT_COSMETICS, badgeIds: [...DEFAULT_COSMETICS.badgeIds] },
      stats: { ...EMPTY_USER_STATS, byGame: {} },
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(created.id, created);
    return created;
  }

  async updateProfile(id: string, patch: ProfilePatch): Promise<UserRecord | null> {
    const current = this.users.get(id);
    if (!current) return null;
    const updated: UserRecord = {
      ...current,
      ...(patch.displayName !== undefined ? { displayName: patch.displayName } : {}),
      ...(patch.avatarUrl !== undefined ? { avatarUrl: patch.avatarUrl } : {}),
      cosmetics: mergeCosmetics(current.cosmetics, patch),
      updatedAt: new Date().toISOString(),
    };
    this.users.set(id, updated);
    return updated;
  }

  async incrementStats(id: string, input: StatsIncrement): Promise<void> {
    const current = this.users.get(id);
    if (!current) return;
    this.users.set(id, {
      ...current,
      stats: addStats(current.stats, input),
      updatedAt: new Date().toISOString(),
    });
  }

  async close(): Promise<void> {
    this.users.clear();
  }
}
