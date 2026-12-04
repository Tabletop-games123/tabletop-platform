import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';

import {
  DEFAULT_USER_ENTITLEMENTS,
  type UserEntitlements,
} from '@tabletop/shared';

import type { Database } from '../db/client';
import { adminAuditLogs, badges, profileComments, sessions, users } from '../db/schema';
import { cosmeticAssets, cosmetics, userCosmetics } from '../db/schema';

export type CosmeticCategory = 'badge' | 'title' | 'frame' | 'banner';

export interface CosmeticRecord {
  id: string;
  slug: string;
  category: CosmeticCategory;
  label: string;
  description: string;
  styleConfig: Record<string, unknown>;
  assetId: string | null;
  grantMode: 'all' | 'manual' | 'rule';
  grantRule: string | null;
  isActive: boolean;
  sortOrder: number;
  ownersCount?: number;
}

export interface CosmeticInput {
  id?: string;
  slug: string;
  category: CosmeticCategory;
  label: string;
  description: string;
  styleConfig: Record<string, unknown>;
  assetId?: string | null | undefined;
  grantMode: 'all' | 'manual' | 'rule';
  grantRule?: string | null | undefined;
  isActive: boolean;
  sortOrder: number;
}

export interface CosmeticAssetRecord {
  id: string;
  mimeType: string;
  data: Buffer;
  size: number;
}

export interface AdminAssetRecord {
  id: string;
  mimeType: string;
  size: number;
  createdAt: string;
  usageCount: number;
}

export interface AdminUserRecord {
  id: string;
  discordId: string;
  discordUsername: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: string;
  isBanned: boolean;
  banReason: string | null;
  entitlements: UserEntitlements;
  badgeIds: string[];
}

export interface AdminCommentRecord {
  id: string;
  profileUserId: string;
  content: string;
  createdAt: string;
}

export interface AdminBadgeRecord {
  id: string;
  slug: string;
  type: 'title' | 'tag';
  label: string;
  variant: string;
  description: string;
}

export interface AdminAuditRecord {
  id: string;
  adminUserId: string | null;
  adminName?: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  payload: unknown;
  createdAt: string;
}

export interface AdminAuditInput {
  adminUserId: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  payload?: unknown;
}

export interface AdminStore {
  searchUsers(query: string, limit: number, filter?: 'all' | 'banned' | 'plus' | 'supporter'): Promise<AdminUserRecord[]>;
  setEntitlements(userId: string, entitlements: UserEntitlements): Promise<void>;
  setBan(userId: string, banned: boolean, reason: string | null): Promise<void>;
  setBadges(userId: string, badgeIds: string[]): Promise<void>;
  listUserComments(userId: string, limit: number): Promise<AdminCommentRecord[]>;
  deleteComment(commentId: string): Promise<void>;
  listBadges(): Promise<AdminBadgeRecord[]>;
  upsertBadge(input: Omit<AdminBadgeRecord, 'id'> & { id?: string }): Promise<AdminBadgeRecord>;
  deleteBadge(id: string): Promise<void>;
  listAudit(limit: number, offset: number, actionPrefix?: string, targetId?: string, q?: string): Promise<AdminAuditRecord[]>;
  addAudit(input: AdminAuditInput): Promise<void>;
  listCosmetics(): Promise<CosmeticRecord[]>;
  saveCosmetic(input: CosmeticInput): Promise<CosmeticRecord>;
  deleteCosmetic(id: string): Promise<void>;
  uploadAsset(mimeType: string, data: Buffer): Promise<{ id: string }>;
  getAsset(id: string): Promise<CosmeticAssetRecord | null>;
  listAssets(): Promise<AdminAssetRecord[]>;
  deleteAsset(id: string): Promise<{ ok: boolean; inUse: number }>;
  grantCosmetic(userId: string, cosmeticId: string, grantedBy: string): Promise<void>;
  revokeCosmetic(userId: string, cosmeticId: string): Promise<void>;
  listUserCosmetics(userId: string): Promise<CosmeticRecord[]>;
  availableCosmetics(userId: string, hasPlus: boolean, badgeIds: string[]): Promise<CosmeticRecord[]>;
  userStats(): Promise<{ total: number; new24h: number; new7d: number; banned: number; supporters: number }>;
  resetSessions(userId: string): Promise<void>;
  bulkGrantByDiscordIds(cosmeticId: string, discordIds: string[], grantedBy: string): Promise<{ granted: number; missing: string[] }>;
}

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function entitlementsOf(raw: unknown): UserEntitlements {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_USER_ENTITLEMENTS, unlockedDecks: [] };
  const value = raw as Partial<UserEntitlements>;
  return {
    hasPlus: Boolean(value.hasPlus),
    unlockedDecks: Array.isArray(value.unlockedDecks)
      ? value.unlockedDecks.filter((deck): deck is string => typeof deck === 'string')
      : [],
  };
}

export class PostgresAdminStore implements AdminStore {
  constructor(private readonly db: Database) {}

  async searchUsers(query: string, limit: number, filter: 'all' | 'banned' | 'plus' | 'supporter' = 'all'): Promise<AdminUserRecord[]> {
    const pattern = `%${query}%`;
    const filters = [
      query
        ? or(
            ilike(users.displayName, pattern),
            ilike(users.discordUsername, pattern),
            ilike(users.discordId, pattern),
            sql`${users.id}::text ILIKE ${pattern}`,
          )
        : undefined,
      filter === 'banned' ? eq(users.isBanned, true) : undefined,
      filter === 'plus' ? sql`(${users.entitlements}->>'hasPlus')::boolean = true` : undefined,
      filter === 'supporter' ? sql`${users.cosmetics}->'badgeIds' ? 'supporter'` : undefined,
    ].filter((clause) => clause !== undefined);
    const rows = await this.db
      .select()
      .from(users)
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(desc(users.createdAt))
      .limit(limit);
    return rows.map((row) => ({
      id: row.id,
      discordId: row.discordId,
      discordUsername: row.discordUsername,
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      createdAt: iso(row.createdAt),
      isBanned: row.isBanned,
      banReason: row.banReason,
      entitlements: entitlementsOf(row.entitlements),
      badgeIds: Array.isArray((row.cosmetics as { badgeIds?: unknown }).badgeIds)
        ? ((row.cosmetics as { badgeIds: string[] }).badgeIds)
        : [],
    }));
  }

  async setEntitlements(userId: string, entitlements: UserEntitlements): Promise<void> {
    await this.db.update(users).set({
      entitlements,
      updatedAt: new Date(),
    }).where(eq(users.id, userId));
  }

  async setBan(userId: string, banned: boolean, reason: string | null): Promise<void> {
    await this.db.update(users).set({
      isBanned: banned,
      banReason: banned ? reason : null,
      updatedAt: new Date(),
    }).where(eq(users.id, userId));
  }

  async setBadges(userId: string, badgeIds: string[]): Promise<void> {
    const [row] = await this.db.select({ cosmetics: users.cosmetics }).from(users)
      .where(eq(users.id, userId)).limit(1);
    if (!row) return;
    await this.db.update(users).set({
      cosmetics: { ...(row.cosmetics as object), badgeIds },
      updatedAt: new Date(),
    }).where(eq(users.id, userId));
  }

  async listUserComments(userId: string, limit: number): Promise<AdminCommentRecord[]> {
    const rows = await this.db.select().from(profileComments)
      .where(eq(profileComments.authorUserId, userId))
      .orderBy(desc(profileComments.createdAt))
      .limit(limit);
    return rows.map((row) => ({
      id: row.id,
      profileUserId: row.profileUserId,
      content: row.content,
      createdAt: iso(row.createdAt),
    }));
  }

  async deleteComment(commentId: string): Promise<void> {
    await this.db.delete(profileComments).where(eq(profileComments.id, commentId));
  }

  async listBadges(): Promise<AdminBadgeRecord[]> {
    const rows = await this.db.select().from(badges).orderBy(badges.createdAt);
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      type: row.type as 'title' | 'tag',
      label: row.label,
      variant: row.variant,
      description: row.description,
    }));
  }

  async upsertBadge(input: Omit<AdminBadgeRecord, 'id'> & { id?: string }): Promise<AdminBadgeRecord> {
    const values = {
      slug: input.slug,
      type: input.type,
      label: input.label,
      variant: input.variant,
      description: input.description,
      updatedAt: new Date(),
    };
    const [row] = input.id
      ? await this.db.update(badges).set(values).where(eq(badges.id, input.id)).returning()
      : await this.db.insert(badges).values(values).returning();
    if (!row) throw new Error('Failed to save badge');
    return {
      id: row.id,
      slug: row.slug,
      type: row.type as 'title' | 'tag',
      label: row.label,
      variant: row.variant,
      description: row.description,
    };
  }

  async deleteBadge(id: string): Promise<void> {
    await this.db.delete(badges).where(eq(badges.id, id));
  }

  async listAudit(
    limit: number,
    offset: number,
    actionPrefix?: string,
    targetId?: string,
    q?: string,
  ): Promise<AdminAuditRecord[]> {
    const conditions = [
      actionPrefix ? ilike(adminAuditLogs.action, `${actionPrefix}%`) : undefined,
      targetId ? ilike(adminAuditLogs.targetId, `%${targetId}%`) : undefined,
      q
        ? or(
            ilike(adminAuditLogs.targetId, `%${q}%`),
            ilike(adminAuditLogs.action, `%${q}%`),
            ilike(users.displayName, `%${q}%`),
          )
        : undefined,
    ].filter((condition) => condition !== undefined);
    const rows = await this.db.select({
      log: adminAuditLogs,
      adminName: users.displayName,
    }).from(adminAuditLogs)
      .leftJoin(users, eq(adminAuditLogs.adminUserId, users.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(adminAuditLogs.createdAt))
      .limit(limit)
      .offset(offset);
    return rows.map(({ log, adminName }) => ({
      id: log.id,
      adminUserId: log.adminUserId,
      adminName,
      action: log.action,
      targetType: log.targetType,
      targetId: log.targetId,
      payload: log.payload,
      createdAt: iso(log.createdAt),
    }));
  }

  async addAudit(input: AdminAuditInput): Promise<void> {
    await this.db.insert(adminAuditLogs).values({
      adminUserId: input.adminUserId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      payload: input.payload ?? null,
    });
  }

  async listCosmetics(): Promise<CosmeticRecord[]> {
    const rows = await this.db.select().from(cosmetics).orderBy(cosmetics.sortOrder, cosmetics.createdAt);
    const counts = await this.db
      .select({ cosmeticId: userCosmetics.cosmeticId, count: sql<number>`count(*)::int` })
      .from(userCosmetics)
      .groupBy(userCosmetics.cosmeticId);
    const ownerCount = new Map(counts.map((row) => [row.cosmeticId, row.count]));
    return rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      category: row.category as CosmeticCategory,
      label: row.label,
      description: row.description,
      styleConfig: (row.styleConfig ?? {}) as Record<string, unknown>,
      assetId: row.assetId,
      grantMode: row.grantMode as 'all' | 'manual' | 'rule',
      grantRule: row.grantRule,
      isActive: row.isActive,
      sortOrder: row.sortOrder,
      ownersCount: ownerCount.get(row.id) ?? 0,
    }));
  }

  async saveCosmetic(input: CosmeticInput): Promise<CosmeticRecord> {
    const values = {
      slug: input.slug,
      category: input.category,
      label: input.label,
      description: input.description,
      styleConfig: input.styleConfig,
      assetId: input.assetId ?? null,
      grantMode: input.grantMode,
      grantRule: input.grantRule ?? null,
      isActive: input.isActive,
      sortOrder: input.sortOrder,
      updatedAt: new Date(),
    };
    const [row] = input.id
      ? await this.db.update(cosmetics).set(values).where(eq(cosmetics.id, input.id)).returning()
      : await this.db.insert(cosmetics).values(values).returning();
    if (!row) throw new Error('Failed to save cosmetic');
    return {
      id: row.id,
      slug: row.slug,
      category: row.category as CosmeticCategory,
      label: row.label,
      description: row.description,
      styleConfig: (row.styleConfig ?? {}) as Record<string, unknown>,
      assetId: row.assetId,
      grantMode: row.grantMode as 'all' | 'manual' | 'rule',
      grantRule: row.grantRule,
      isActive: row.isActive,
      sortOrder: row.sortOrder,
    };
  }

  async deleteCosmetic(id: string): Promise<void> {
    await this.db.delete(cosmetics).where(eq(cosmetics.id, id));
  }

  async uploadAsset(mimeType: string, data: Buffer): Promise<{ id: string }> {
    const [row] = await this.db.insert(cosmeticAssets).values({
      mimeType,
      data,
      size: data.byteLength,
    }).returning({ id: cosmeticAssets.id });
    if (!row) throw new Error('Failed to upload asset');
    return { id: row.id };
  }

  async getAsset(id: string): Promise<CosmeticAssetRecord | null> {
    const [row] = await this.db.select().from(cosmeticAssets).where(eq(cosmeticAssets.id, id)).limit(1);
    return row ? { id: row.id, mimeType: row.mimeType, data: Buffer.from(row.data), size: row.size } : null;
  }

  async listAssets(): Promise<AdminAssetRecord[]> {
    const rows = await this.db.select({
      asset: cosmeticAssets,
      usageCount: sql<number>`count(${cosmetics.id})::int`,
    }).from(cosmeticAssets)
      .leftJoin(cosmetics, eq(cosmetics.assetId, cosmeticAssets.id))
      .groupBy(cosmeticAssets.id)
      .orderBy(desc(cosmeticAssets.createdAt));
    return rows.map(({ asset, usageCount }) => ({
      id: asset.id,
      mimeType: asset.mimeType,
      size: asset.size,
      createdAt: iso(asset.createdAt),
      usageCount,
    }));
  }

  async deleteAsset(id: string): Promise<{ ok: boolean; inUse: number }> {
    const [usage] = await this.db.select({ count: sql<number>`count(*)::int` })
      .from(cosmetics).where(eq(cosmetics.assetId, id));
    const inUse = usage?.count ?? 0;
    if (inUse > 0) return { ok: false, inUse };
    await this.db.delete(cosmeticAssets).where(eq(cosmeticAssets.id, id));
    return { ok: true, inUse: 0 };
  }

  async grantCosmetic(userId: string, cosmeticId: string, grantedBy: string): Promise<void> {
    await this.db.insert(userCosmetics).values({ userId, cosmeticId, grantedBy }).onConflictDoNothing();
    const [cosmetic] = await this.db.select({ category: cosmetics.category, slug: cosmetics.slug })
      .from(cosmetics).where(eq(cosmetics.id, cosmeticId)).limit(1);
    if (cosmetic?.category === 'badge') {
      const [user] = await this.db.select({ cosmetics: users.cosmetics }).from(users)
        .where(eq(users.id, userId)).limit(1);
      if (user) {
        const current = user.cosmetics as { badgeIds?: string[] };
        const badgeIds = Array.isArray(current.badgeIds) ? current.badgeIds : [];
        if (!badgeIds.includes(cosmetic.slug)) {
          await this.db.update(users).set({
            cosmetics: { ...current, badgeIds: [...badgeIds, cosmetic.slug] },
            updatedAt: new Date(),
          }).where(eq(users.id, userId));
        }
      }
    }
  }

  async revokeCosmetic(userId: string, cosmeticId: string): Promise<void> {
    await this.db.delete(userCosmetics).where(and(
      eq(userCosmetics.userId, userId),
      eq(userCosmetics.cosmeticId, cosmeticId),
    ));
    const [cosmetic] = await this.db.select({ category: cosmetics.category, slug: cosmetics.slug })
      .from(cosmetics).where(eq(cosmetics.id, cosmeticId)).limit(1);
    if (cosmetic?.category === 'badge') {
      const [user] = await this.db.select({ cosmetics: users.cosmetics }).from(users)
        .where(eq(users.id, userId)).limit(1);
      if (user) {
        const current = user.cosmetics as { badgeIds?: string[] };
        const badgeIds = Array.isArray(current.badgeIds) ? current.badgeIds : [];
        await this.db.update(users).set({
          cosmetics: { ...current, badgeIds: badgeIds.filter((id) => id !== cosmetic.slug) },
          updatedAt: new Date(),
        }).where(eq(users.id, userId));
      }
    }
  }

  async listUserCosmetics(userId: string): Promise<CosmeticRecord[]> {
    const rows = await this.db
      .select({ cosmetic: cosmetics })
      .from(userCosmetics)
      .innerJoin(cosmetics, eq(userCosmetics.cosmeticId, cosmetics.id))
      .where(eq(userCosmetics.userId, userId));
    return rows.map(({ cosmetic }) => ({
      id: cosmetic.id,
      slug: cosmetic.slug,
      category: cosmetic.category as CosmeticCategory,
      label: cosmetic.label,
      description: cosmetic.description,
      styleConfig: (cosmetic.styleConfig ?? {}) as Record<string, unknown>,
      assetId: cosmetic.assetId,
      grantMode: cosmetic.grantMode as 'all' | 'manual' | 'rule',
      grantRule: cosmetic.grantRule,
      isActive: cosmetic.isActive,
      sortOrder: cosmetic.sortOrder,
    }));
  }

  async availableCosmetics(userId: string, hasPlus: boolean, badgeIds: string[]): Promise<CosmeticRecord[]> {
    const all = await this.listCosmetics();
    const manual = new Set((await this.listUserCosmetics(userId)).map((item) => item.slug));
    return all.filter((item) => {
      if (!item.isActive) return false;
      if (item.grantMode === 'all') return true;
      if (item.grantMode === 'manual') return manual.has(item.slug);
      if (item.grantRule === 'has_plus') return hasPlus;
      if (item.grantRule === 'early_player') return badgeIds.includes('early_player');
      if (item.grantRule === 'supporter') return manual.has(item.slug);
      return false;
    });
  }

  async userStats() {
    const now = Date.now();
    const [row] = await this.db.select({
      total: sql<number>`count(*)::int`,
      new24h: sql<number>`count(*) filter (where ${users.createdAt} >= ${new Date(now - 86_400_000)})::int`,
      new7d: sql<number>`count(*) filter (where ${users.createdAt} >= ${new Date(now - 7 * 86_400_000)})::int`,
      banned: sql<number>`count(*) filter (where ${users.isBanned})::int`,
      supporters: sql<number>`count(*) filter (where ${users.cosmetics}->'badgeIds' ? 'supporter')::int`,
    }).from(users);
    return row ?? { total: 0, new24h: 0, new7d: 0, banned: 0, supporters: 0 };
  }

  async resetSessions(userId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }

  async bulkGrantByDiscordIds(
    cosmeticId: string,
    discordIds: string[],
    grantedBy: string,
  ): Promise<{ granted: number; missing: string[] }> {
    const rows = await this.db.select({ id: users.id, discordId: users.discordId })
      .from(users)
      .where(inArray(users.discordId, discordIds));
    const found = new Set(rows.map((row) => row.discordId));
    for (const row of rows) await this.grantCosmetic(row.id, cosmeticId, grantedBy);
    return {
      granted: rows.length,
      missing: discordIds.filter((id) => !found.has(id)),
    };
  }
}

/** Минимальный in-memory вариант для tests/dev: пользовательские данные пусты. */
export class MemoryAdminStore implements AdminStore {
  private readonly audit: AdminAuditRecord[] = [];
  private readonly badgeList = new Map<string, AdminBadgeRecord>();
  private readonly cosmeticList = new Map<string, CosmeticRecord>();
  private readonly assetList = new Map<string, CosmeticAssetRecord>();
  private readonly grants = new Map<string, Set<string>>();

  async searchUsers(): Promise<AdminUserRecord[]> { return []; }
  async setEntitlements(): Promise<void> {}
  async setBan(): Promise<void> {}
  async setBadges(): Promise<void> {}
  async listUserComments(): Promise<AdminCommentRecord[]> { return []; }
  async deleteComment(): Promise<void> {}
  async listBadges(): Promise<AdminBadgeRecord[]> { return [...this.badgeList.values()]; }
  async upsertBadge(input: Omit<AdminBadgeRecord, 'id'> & { id?: string }): Promise<AdminBadgeRecord> {
    const record = { ...input, id: input.id ?? crypto.randomUUID() };
    this.badgeList.set(record.id, record);
    return record;
  }
  async deleteBadge(id: string): Promise<void> { this.badgeList.delete(id); }
  async listAudit(limit: number, offset: number, actionPrefix?: string, targetId?: string, q?: string): Promise<AdminAuditRecord[]> {
    return this.audit
      .filter((entry) => (!actionPrefix || entry.action.startsWith(actionPrefix))
        && (!targetId || entry.targetId?.includes(targetId))
        && (!q || (entry.targetId?.includes(q) || entry.action.includes(q) || (entry.adminName ?? '').includes(q))))
      .slice(offset, offset + limit);
  }
  async addAudit(input: AdminAuditInput): Promise<void> {
    this.audit.unshift({
      id: crypto.randomUUID(),
      adminUserId: input.adminUserId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      payload: input.payload ?? null,
      createdAt: new Date().toISOString(),
    });
  }
  async listCosmetics(): Promise<CosmeticRecord[]> {
    return [...this.cosmeticList.values()]
      .map((item) => ({ ...item, ownersCount: [...this.grants.values()].filter((set) => set.has(item.id)).length }))
      .sort((a, b) => b.sortOrder - a.sortOrder);
  }
  async saveCosmetic(input: CosmeticInput): Promise<CosmeticRecord> {
    const record = { ...input, id: input.id ?? crypto.randomUUID(), assetId: input.assetId ?? null, grantRule: input.grantRule ?? null };
    this.cosmeticList.set(record.id, record);
    return record;
  }
  async deleteCosmetic(id: string): Promise<void> { this.cosmeticList.delete(id); }
  async uploadAsset(mimeType: string, data: Buffer): Promise<{ id: string }> {
    const id = crypto.randomUUID();
    this.assetList.set(id, { id, mimeType, data, size: data.byteLength });
    return { id };
  }
  async getAsset(id: string): Promise<CosmeticAssetRecord | null> { return this.assetList.get(id) ?? null; }
  async listAssets(): Promise<AdminAssetRecord[]> {
    return [...this.assetList.values()].map((asset) => ({ id: asset.id, mimeType: asset.mimeType, size: asset.size, createdAt: new Date().toISOString(), usageCount: 0 }));
  }
  async deleteAsset(id: string): Promise<{ ok: boolean; inUse: number }> { this.assetList.delete(id); return { ok: true, inUse: 0 }; }
  async grantCosmetic(userId: string, cosmeticId: string, _grantedBy?: string): Promise<void> {
    const set = this.grants.get(userId) ?? new Set<string>();
    set.add(cosmeticId);
    this.grants.set(userId, set);
  }
  async revokeCosmetic(userId: string, cosmeticId: string): Promise<void> {
    this.grants.get(userId)?.delete(cosmeticId);
  }
  async listUserCosmetics(userId: string): Promise<CosmeticRecord[]> {
    return [...(this.grants.get(userId) ?? [])]
      .map((id) => this.cosmeticList.get(id))
      .filter((item): item is CosmeticRecord => Boolean(item));
  }
  async availableCosmetics(userId: string, hasPlus: boolean, badgeIds: string[]): Promise<CosmeticRecord[]> {
    const manual = new Set((await this.listUserCosmetics(userId)).map((item) => item.id));
    return (await this.listCosmetics()).filter((item) => {
      if (!item.isActive) return false;
      if (item.grantMode === 'all') return true;
      if (item.grantMode === 'manual') return manual.has(item.id);
      if (item.grantRule === 'has_plus') return hasPlus;
      if (item.grantRule === 'early_player') return badgeIds.includes('early_player');
      return false;
    });
  }
  async userStats() { return { total: 0, new24h: 0, new7d: 0, banned: 0, supporters: 0 }; }
  async resetSessions(): Promise<void> {}
  async bulkGrantByDiscordIds(): Promise<{ granted: number; missing: string[] }> {
    return { granted: 0, missing: [] };
  }
}
