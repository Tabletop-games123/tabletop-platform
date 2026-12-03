import type { ChatMessageDTO } from '@tabletop/shared';

import type { SessionStore } from '../auth/session';
import { MemoryCommentStore, MemoryFriendStore } from '../social/memory';
import type { CommentStore, FriendStore } from '../social/types';
import { MemoryUserStore } from '../users/memory';
import type { UserStore } from '../users/types';
import { MemoryAdminStore, type AdminStore } from '../admin/store';
import { MemorySessionStore } from '../auth/session';
import {
  MemoryMatchRepository,
  MemorySnapshotStore,
  type ActionsStore,
  type ChatStore,
  type MatchRepository,
  type OutboxStore,
  type PublicRoomsStore,
  type SnapshotStore,
} from '../rooms/types';

export interface Persistence {
  mode: 'redis+postgres' | 'postgres' | 'memory';
  snapshots: SnapshotStore;
  matches: MatchRepository;
  chat: ChatStore;
  actions: ActionsStore;
  outbox: OutboxStore;
  publicRooms: PublicRoomsStore;
  sessions: SessionStore;
  users: UserStore;
  comments: CommentStore;
  friends: FriendStore;
  admin: AdminStore;
  health(): Promise<{ ok: boolean; redis?: boolean; postgres?: boolean }>;
  close(): Promise<void>;
}

class MemoryChatStore implements ChatStore {
  private readonly rooms = new Map<string, ChatMessageDTO[]>();
  private readonly seqs = new Map<string, number>();

  async appendChat(code: string, message: ChatMessageDTO): Promise<void> {
    const list = this.rooms.get(code) ?? [];
    list.push(message);
    if (list.length > 150) {
      list.splice(0, list.length - 150);
    }
    this.rooms.set(code, list);
  }

  async readChat(code: string): Promise<ChatMessageDTO[]> {
    return [...(this.rooms.get(code) ?? [])];
  }

  async updateChat(code: string, message: ChatMessageDTO): Promise<boolean> {
    const list = this.rooms.get(code);
    if (!list) {
      return false;
    }
    const index = list.findIndex((entry) => entry.id === message.id);
    if (index === -1) {
      return false;
    }
    list[index] = message;
    return true;
  }

  async removeClaims(code: string): Promise<string[]> {
    const list = this.rooms.get(code) ?? [];
    const removed = list.filter((entry) => entry.kind === 'claim').map((entry) => entry.id);
    this.rooms.set(code, list.filter((entry) => entry.kind !== 'claim'));
    return removed;
  }

  async clearChat(code: string): Promise<void> {
    this.rooms.set(code, []);
  }

  async nextChatSeq(code: string, floor: number): Promise<number> {
    const next = Math.max(this.seqs.get(code) ?? 0, floor) + 1;
    this.seqs.set(code, next);
    return next;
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

export function memoryPersistence(config: { sessionTtlSeconds: number }): Persistence {
  const users = new MemoryUserStore();
  const comments = new MemoryCommentStore(users);
  const friends = new MemoryFriendStore();
  return {
    mode: 'memory',
    snapshots: new MemorySnapshotStore(),
    matches: new MemoryMatchRepository(users),
    chat: new MemoryChatStore(),
    actions: new MemoryActionsStore(),
    outbox: new MemoryOutboxStore(),
    publicRooms: new MemoryPublicRoomsStore(),
    sessions: new MemorySessionStore(config.sessionTtlSeconds),
    users,
    comments,
    friends,
    admin: new MemoryAdminStore(),
    async health() {
      return { ok: true };
    },
    async close() {
      return undefined;
    },
  };
}
