import { randomUUID } from 'node:crypto';

import type { ProfileCommentDTO } from '@tabletop/shared';

import type { UserStore } from '../users/types';
import { socialUser } from './types';
import type {
  CommentRecord,
  CommentStore,
  FriendLists,
  FriendRequestResult,
  FriendStore,
  FriendshipRecord,
} from './types';

export class MemoryCommentStore implements CommentStore {
  private readonly comments = new Map<string, CommentRecord>();

  constructor(private readonly users: UserStore) {}

  async list(profileUserId: string, limit: number, offset: number) {
    const all = [...this.comments.values()]
      .filter((comment) => comment.profileUserId === profileUserId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
    const comments: ProfileCommentDTO[] = [];
    for (const comment of all.slice(offset, offset + limit)) {
      const author = await this.users.getById(comment.authorUserId);
      if (!author) continue;
      comments.push({
        id: comment.id,
        profileUserId: comment.profileUserId,
        author: socialUser(author),
        content: comment.content,
        createdAt: comment.createdAt,
      });
    }
    return { comments, total: all.length };
  }

  async create(profileUserId: string, authorUserId: string, content: string): Promise<ProfileCommentDTO | null> {
    const author = await this.users.getById(authorUserId);
    if (!author) return null;
    const record: CommentRecord = {
      id: randomUUID(),
      profileUserId,
      authorUserId,
      content,
      createdAt: new Date().toISOString(),
    };
    this.comments.set(record.id, record);
    return {
      id: record.id,
      profileUserId,
      author: socialUser(author),
      content,
      createdAt: record.createdAt,
    };
  }

  async get(commentId: string): Promise<CommentRecord | null> {
    return this.comments.get(commentId) ?? null;
  }

  async remove(commentId: string): Promise<void> {
    this.comments.delete(commentId);
  }
}

export class MemoryFriendStore implements FriendStore {
  private readonly links = new Map<string, FriendshipRecord>();

  async list(userId: string): Promise<FriendLists> {
    const friends: FriendshipRecord[] = [];
    const incoming: FriendshipRecord[] = [];
    const outgoing: FriendshipRecord[] = [];
    for (const link of this.links.values()) {
      if (link.status === 'accepted' && (link.requesterId === userId || link.addresseeId === userId)) {
        friends.push(link);
      } else if (link.status === 'pending' && link.addresseeId === userId) {
        incoming.push(link);
      } else if (link.status === 'pending' && link.requesterId === userId) {
        outgoing.push(link);
      }
    }
    return { friends, incoming, outgoing };
  }

  async get(linkId: string): Promise<FriendshipRecord | null> {
    return this.links.get(linkId) ?? null;
  }

  async findPair(leftId: string, rightId: string): Promise<FriendshipRecord | null> {
    return [...this.links.values()].find((link) => (
      (link.requesterId === leftId && link.addresseeId === rightId)
      || (link.requesterId === rightId && link.addresseeId === leftId)
    )) ?? null;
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
        existing.status = 'accepted';
        return { status: 'accepted', record: existing };
      }
      return { status: 'pending', record: existing };
    }
    const record: FriendshipRecord = {
      id: randomUUID(),
      requesterId,
      addresseeId,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    this.links.set(record.id, record);
    return { status: 'pending', record };
  }

  async accept(linkId: string, addresseeId: string): Promise<FriendshipRecord | null> {
    const link = this.links.get(linkId);
    if (!link || link.addresseeId !== addresseeId || link.status !== 'pending') {
      return null;
    }
    link.status = 'accepted';
    return link;
  }

  async decline(linkId: string, addresseeId: string): Promise<boolean> {
    const link = this.links.get(linkId);
    if (!link || link.addresseeId !== addresseeId || link.status !== 'pending') {
      return false;
    }
    this.links.delete(linkId);
    return true;
  }

  async remove(userId: string, friendUserId: string): Promise<boolean> {
    const link = await this.findPair(userId, friendUserId);
    if (!link || link.status !== 'accepted') {
      return false;
    }
    this.links.delete(link.id);
    return true;
  }

  async friendIds(userId: string): Promise<string[]> {
    return [...this.links.values()]
      .filter((link) => link.status === 'accepted' && (link.requesterId === userId || link.addresseeId === userId))
      .map((link) => (link.requesterId === userId ? link.addresseeId : link.requesterId));
  }
}
