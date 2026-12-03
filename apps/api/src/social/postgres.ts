import { and, count, desc, eq, lt, or } from 'drizzle-orm';

import type { ProfileCommentDTO, UserCosmetics } from '@tabletop/shared';

import type { Database } from '../db/client';
import { friendships, profileComments, users } from '../db/schema';
import type { UserRecord } from '../users/types';
import { socialUser } from './types';
import type {
  CommentRecord,
  CommentStore,
  FriendLists,
  FriendRequestResult,
  FriendStore,
  FriendshipRecord,
} from './types';

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : value;
}

function linkFromRow(row: typeof friendships.$inferSelect): FriendshipRecord {
  return {
    id: row.id,
    requesterId: row.requesterId,
    addresseeId: row.addresseeId,
    status: row.status,
    createdAt: iso(row.createdAt),
  };
}

function userFromRow(row: {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  cosmetics: unknown;
}): Pick<UserRecord, 'id' | 'displayName' | 'avatarUrl' | 'cosmetics'> {
  return {
    id: row.id,
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    cosmetics: row.cosmetics as UserCosmetics,
  };
}

export class PostgresCommentStore implements CommentStore {
  constructor(private readonly db: Database) {}

  async list(profileUserId: string, limit: number, offset: number, cursor?: string) {
    const cursorParts = cursor ? cursor.split('__') : null;
    const cursorCreatedAt = cursorParts?.[0] ? new Date(cursorParts[0]) : null;
    const cursorId = cursorParts?.[1] ?? null;
    const where = cursorCreatedAt && cursorId
      ? and(
        eq(profileComments.profileUserId, profileUserId),
        or(
          lt(profileComments.createdAt, cursorCreatedAt),
          and(eq(profileComments.createdAt, cursorCreatedAt), lt(profileComments.id, cursorId)),
        ),
      )
      : eq(profileComments.profileUserId, profileUserId);

    const rows = await this.db
      .select({
        id: profileComments.id,
        profileUserId: profileComments.profileUserId,
        content: profileComments.content,
        createdAt: profileComments.createdAt,
        authorId: users.id,
        authorName: users.displayName,
        authorAvatar: users.avatarUrl,
        authorCosmetics: users.cosmetics,
      })
      .from(profileComments)
      .innerJoin(users, eq(profileComments.authorUserId, users.id))
      .where(where)
      .orderBy(desc(profileComments.createdAt))
      .limit(limit)
      .offset(offset);

    const [totalRow] = await this.db
      .select({ value: count() })
      .from(profileComments)
      .where(eq(profileComments.profileUserId, profileUserId));

    const comments: ProfileCommentDTO[] = rows.map((row) => ({
      id: row.id,
      profileUserId: row.profileUserId,
      author: socialUser(userFromRow({
        id: row.authorId,
        displayName: row.authorName,
        avatarUrl: row.authorAvatar,
        cosmetics: row.authorCosmetics,
      })),
      content: row.content,
      createdAt: iso(row.createdAt),
    }));
    const hasMore = rows.length === limit && rows.length > 0;
    const nextCursor = hasMore
      ? `${iso(rows[rows.length - 1]!.createdAt)}__${rows[rows.length - 1]!.id}`
      : undefined;
    return nextCursor
      ? { comments, total: Number(totalRow?.value ?? 0), nextCursor }
      : { comments, total: Number(totalRow?.value ?? 0) };
  }

  async create(profileUserId: string, authorUserId: string, content: string): Promise<ProfileCommentDTO | null> {
    const [author] = await this.db
      .select({
        id: users.id,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        cosmetics: users.cosmetics,
      })
      .from(users)
      .where(eq(users.id, authorUserId))
      .limit(1);
    if (!author) return null;
    const [row] = await this.db.insert(profileComments).values({
      profileUserId,
      authorUserId,
      content,
    }).returning();
    if (!row) return null;
    return {
      id: row.id,
      profileUserId: row.profileUserId,
      author: socialUser(userFromRow(author)),
      content: row.content,
      createdAt: iso(row.createdAt),
    };
  }

  async get(commentId: string): Promise<CommentRecord | null> {
    const [row] = await this.db
      .select()
      .from(profileComments)
      .where(eq(profileComments.id, commentId))
      .limit(1);
    if (!row) return null;
    return {
      id: row.id,
      profileUserId: row.profileUserId,
      authorUserId: row.authorUserId,
      content: row.content,
      createdAt: iso(row.createdAt),
    };
  }

  async remove(commentId: string): Promise<void> {
    await this.db.delete(profileComments).where(eq(profileComments.id, commentId));
  }
}

export class PostgresFriendStore implements FriendStore {
  constructor(private readonly db: Database) {}

  async list(userId: string): Promise<FriendLists> {
    const rows = await this.db
      .select()
      .from(friendships)
      .where(or(
        eq(friendships.requesterId, userId),
        eq(friendships.addresseeId, userId),
      ));
    const links = rows.map(linkFromRow);
    return {
      friends: links.filter((link) => link.status === 'accepted'),
      incoming: links.filter((link) => link.status === 'pending' && link.addresseeId === userId),
      outgoing: links.filter((link) => link.status === 'pending' && link.requesterId === userId),
    };
  }

  async get(linkId: string): Promise<FriendshipRecord | null> {
    const [row] = await this.db.select().from(friendships).where(eq(friendships.id, linkId)).limit(1);
    return row ? linkFromRow(row) : null;
  }

  async findPair(leftId: string, rightId: string): Promise<FriendshipRecord | null> {
    const [row] = await this.db
      .select()
      .from(friendships)
      .where(or(
        and(eq(friendships.requesterId, leftId), eq(friendships.addresseeId, rightId)),
        and(eq(friendships.requesterId, rightId), eq(friendships.addresseeId, leftId)),
      ))
      .limit(1);
    return row ? linkFromRow(row) : null;
  }

  async request(requesterId: string, addresseeId: string): Promise<FriendRequestResult> {
    if (requesterId === addresseeId) {
      return { status: 'self', record: null };
    }
    const existing = await this.findPair(requesterId, addresseeId);
    if (existing) {
      if (existing.status === 'accepted') {
        return { status: 'already_friends', record: existing };
      }
      if (existing.requesterId === addresseeId) {
        const accepted = await this.accept(existing.id, requesterId);
        return accepted
          ? { status: 'accepted', record: accepted }
          : { status: 'pending', record: existing };
      }
      return { status: 'pending', record: existing };
    }
    const [row] = await this.db.insert(friendships).values({
      requesterId,
      addresseeId,
      status: 'pending',
    }).onConflictDoNothing().returning();
    if (row) {
      return { status: 'pending', record: linkFromRow(row) };
    }
    const raced = await this.findPair(requesterId, addresseeId);
    if (!raced) {
      throw new Error('Failed to create friendship');
    }
    return { status: raced.status, record: raced };
  }

  async accept(linkId: string, addresseeId: string): Promise<FriendshipRecord | null> {
    const [row] = await this.db
      .update(friendships)
      .set({ status: 'accepted' })
      .where(and(
        eq(friendships.id, linkId),
        eq(friendships.addresseeId, addresseeId),
        eq(friendships.status, 'pending'),
      ))
      .returning();
    return row ? linkFromRow(row) : null;
  }

  async decline(linkId: string, addresseeId: string): Promise<boolean> {
    const rows = await this.db
      .delete(friendships)
      .where(and(
        eq(friendships.id, linkId),
        eq(friendships.addresseeId, addresseeId),
        eq(friendships.status, 'pending'),
      ))
      .returning({ id: friendships.id });
    return rows.length > 0;
  }

  async remove(userId: string, friendUserId: string): Promise<boolean> {
    const rows = await this.db
      .delete(friendships)
      .where(and(
        eq(friendships.status, 'accepted'),
        or(
          and(eq(friendships.requesterId, userId), eq(friendships.addresseeId, friendUserId)),
          and(eq(friendships.requesterId, friendUserId), eq(friendships.addresseeId, userId)),
        ),
      ))
      .returning({ id: friendships.id });
    return rows.length > 0;
  }

  async friendIds(userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ requesterId: friendships.requesterId, addresseeId: friendships.addresseeId })
      .from(friendships)
      .where(and(
        eq(friendships.status, 'accepted'),
        or(
          eq(friendships.requesterId, userId),
          eq(friendships.addresseeId, userId),
        ),
      ));
    return rows
      .map((row) => (row.requesterId === userId ? row.addresseeId : row.requesterId))
      .filter((id) => id !== userId);
  }
}
