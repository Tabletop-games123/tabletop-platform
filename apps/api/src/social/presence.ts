import type {
  FriendPresenceDTO,
  PresenceStatus,
  RoomInviteDTO,
} from '@tabletop/shared';

import type { FriendStore } from './types';

interface PresenceIo {
  to(room: string): {
    emit(event: string, payload: unknown): unknown;
  };
}

interface PresenceEntry {
  /** socketId → комната, к которой привязан этот сокет. */
  sockets: Map<string, string | null>;
}

/**
 * Пользователь считается online, пока у него есть хотя бы один сокет;
 * in_room — если хотя бы один из его сокетов находится в комнате.
 */
export class PresenceService {
  private readonly users = new Map<string, PresenceEntry>();

  constructor(
    private readonly friends: FriendStore,
    private readonly io: PresenceIo,
  ) {}

  async register(userId: string, socketId: string): Promise<void> {
    const entry = this.users.get(userId) ?? { sockets: new Map<string, string | null>() };
    entry.sockets.set(socketId, null);
    this.users.set(userId, entry);
    await this.broadcast(userId);
  }

  async setRoom(userId: string, socketId: string, roomCode: string | null): Promise<void> {
    const entry = this.users.get(userId);
    if (!entry?.sockets.has(socketId)) {
      return;
    }
    entry.sockets.set(socketId, roomCode);
    await this.broadcast(userId);
  }

  async unregister(userId: string, socketId: string): Promise<void> {
    const entry = this.users.get(userId);
    if (!entry) {
      return;
    }
    entry.sockets.delete(socketId);
    if (entry.sockets.size === 0) {
      this.users.delete(userId);
    }
    await this.broadcast(userId);
  }

  status(userId: string): { status: PresenceStatus; roomCode: string | null } {
    const entry = this.users.get(userId);
    if (!entry || entry.sockets.size === 0) {
      return { status: 'offline', roomCode: null };
    }
    const roomCode = [...entry.sockets.values()].find((value): value is string => Boolean(value)) ?? null;
    return { status: roomCode ? 'in_room' : 'online', roomCode };
  }

  async invite(fromUserId: string, targetUserId: string, invite: RoomInviteDTO): Promise<boolean> {
    if (fromUserId === targetUserId) {
      return false;
    }
    const friendIds = await this.friends.friendIds(fromUserId);
    if (!friendIds.includes(targetUserId)) {
      return false;
    }
    const target = this.users.get(targetUserId);
    if (!target || target.sockets.size === 0) {
      return false;
    }
    for (const socketId of target.sockets.keys()) {
      this.io.to(socketId).emit('room:invite', invite);
    }
    return true;
  }

  private async broadcast(userId: string): Promise<void> {
    const payload: FriendPresenceDTO = {
      userId,
      ...this.status(userId),
    };
    const friendIds = await this.friends.friendIds(userId);
    for (const friendId of friendIds) {
      const friend = this.users.get(friendId);
      if (!friend) {
        continue;
      }
      for (const socketId of friend.sockets.keys()) {
        this.io.to(socketId).emit('friend:presence', payload);
      }
    }
  }
}
