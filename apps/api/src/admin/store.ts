import { desc, eq, ilike, or, sql } from 'drizzle-orm';

import {
  DEFAULT_USER_ENTITLEMENTS,
  type UserEntitlements,
} from '@tabletop/shared';

import type { Database } from '../db/client';
import { adminAuditLogs, badges, profileComments, users } from '../db/schema';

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
  searchUsers(query: string, limit: number): Promise<AdminUserRecord[]>;
  setEntitlements(userId: string, entitlements: UserEntitlements): Promise<void>;
  setBan(userId: string, banned: boolean, reason: string | null): Promise<void>;
  setBadges(userId: string, badgeIds: string[]): Promise<void>;
  listUserComments(userId: string, limit: number): Promise<AdminCommentRecord[]>;
  deleteComment(commentId: string): Promise<void>;
  listBadges(): Promise<AdminBadgeRecord[]>;
  upsertBadge(input: Omit<AdminBadgeRecord, 'id'> & { id?: string }): Promise<AdminBadgeRecord>;
  deleteBadge(id: string): Promise<void>;
  listAudit(limit: number, offset: number): Promise<AdminAuditRecord[]>;
  addAudit(input: AdminAuditInput): Promise<void>;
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

  async searchUsers(query: string, limit: number): Promise<AdminUserRecord[]> {
    const pattern = `%${query}%`;
    const rows = await this.db
      .select()
      .from(users)
      .where(or(
        ilike(users.displayName, pattern),
        ilike(users.discordUsername, pattern),
        ilike(users.discordId, pattern),
        sql`${users.id}::text ILIKE ${pattern}`,
      ))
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

  async listAudit(limit: number, offset: number): Promise<AdminAuditRecord[]> {
    const rows = await this.db.select().from(adminAuditLogs)
      .orderBy(desc(adminAuditLogs.createdAt))
      .limit(limit)
      .offset(offset);
    return rows.map((row) => ({
      id: row.id,
      adminUserId: row.adminUserId,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      payload: row.payload,
      createdAt: iso(row.createdAt),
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
}

/** Минимальный in-memory вариант для tests/dev: пользовательские данные пусты. */
export class MemoryAdminStore implements AdminStore {
  private readonly audit: AdminAuditRecord[] = [];
  private readonly badgeList = new Map<string, AdminBadgeRecord>();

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
  async listAudit(limit: number, offset: number): Promise<AdminAuditRecord[]> {
    return this.audit.slice(offset, offset + limit);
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
}
