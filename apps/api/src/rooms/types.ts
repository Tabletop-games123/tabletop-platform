import type { ChatMessageDTO, LobbyJournalEntryDTO, RoomMetaDTO, RoomMemberDTO } from '@tabletop/shared';

import type { UserStore } from '../users/types';

export interface RoomSnapshot {
  version: 1;
  meta: RoomMetaDTO;
  members: RoomMemberDTO[];
  bannedIds: string[];
  lobbyJournal: LobbyJournalEntryDTO[];
  matchId: string | null;
  seed: number;
  gameState: unknown;
  /** Момент старта матча и его стартовая конфигурация для replay. */
  startedAt?: number;
  initialSnapshot?: unknown;
  revision: number;
  persistedMatchFinished: boolean;
  commandCache: Record<string, { hash: string; revision: number }>;
  chatSeq?: number;
  /** Временный карантин IP после бана: hash(ip) → timestamp окончания. */
  ipBans?: Record<string, number>;
  /** hash(ip) участников: нужен только серверу для анти-обхода бана. */
  memberIpHashes?: Record<string, string>;
  /** Время последнего осмысленного действия (не пинги/реконнекты). */
  lastActivityAt?: number;
  /** Неизменный ключ создателя: userId или session playerId (server-only). */
  creatorKey?: string;
  /** Баны по стабильным идентификаторам, помимо playerId/IP. */
  bannedUserIds?: string[];
  bannedSessionHashes?: string[];
  bannedUserIdsByPlayer?: Record<string, string>;
  bannedSessionHashesByPlayer?: Record<string, string>;
  /** userId и hash сессии участников: только серверу, для анти-обхода бана. */
  memberUserIds?: Record<string, string>;
  memberSessionHashes?: Record<string, string>;
}

export interface SnapshotStore {
  get(code: string): Promise<RoomSnapshot | null>;
  /** Атомарная запись снапшота по revision (CAS). true — записано, false — устаревшая ревизия. */
  save(snapshot: RoomSnapshot, revision: number): Promise<boolean>;
  delete(code: string): Promise<void>;
  close(): Promise<void>;
}

export interface MatchFact {
  type: string;
  actorId: string | null;
  data: Record<string, string | number | boolean>;
}

export interface MatchParticipant {
  playerId: string;
  nickname: string;
  role: string;
  team: string | null;
  userId?: string | null;
  avatarUrl?: string | null;
}

export interface MatchFinishInput {
  matchId: string;
  roomCode: string;
  gameId: string;
  mode: string;
  seed: number;
  engineVersion: number;
  winner: string | null;
  reason: string | null;
  participants: MatchParticipant[];
  facts: MatchFact[];
  initialSnapshot: unknown;
  actions: unknown[];
  startedAt: number;
  finishedAt: number;
}

export interface MatchRepository {
  /** Идемпотентная фиксация завершённого матча (одной транзакцией). */
  persistMatchFinish(input: MatchFinishInput): Promise<void>;
  close(): Promise<void>;
}

export interface ChatStore {
  appendChat(code: string, message: ChatMessageDTO): Promise<void>;
  readChat(code: string): Promise<ChatMessageDTO[]>;
  updateChat(code: string, message: ChatMessageDTO): Promise<boolean>;
  removeClaims(code: string): Promise<string[]>;
  clearChat(code: string): Promise<void>;
  /** Монотонный seq: не меньше floor и всегда больше предыдущего значения. */
  nextChatSeq(code: string, floor: number): Promise<number>;
}

export interface ActionsStore {
  appendAction(code: string, action: unknown): Promise<void>;
  readActions(code: string): Promise<unknown[]>;
  clearActions(code: string): Promise<void>;
}

export interface OutboxStore {
  outboxSet(matchId: string, payload: unknown): Promise<void>;
  outboxAll(): Promise<Record<string, string>>;
  outboxDelete(matchId: string): Promise<void>;
}

export interface PublicRoomsStore {
  setPublicRoom(code: string, summary: unknown): Promise<void>;
  removePublicRoom(code: string): Promise<void>;
  listPublicRooms(): Promise<Record<string, string>>;
}

export class MemorySnapshotStore implements SnapshotStore {
  private readonly rooms = new Map<string, RoomSnapshot>();

  async get(code: string): Promise<RoomSnapshot | null> {
    return this.rooms.get(code) ?? null;
  }

  async save(snapshot: RoomSnapshot, revision: number): Promise<boolean> {
    const current = this.rooms.get(snapshot.meta.code);
    if (current && current.revision >= revision) {
      return false;
    }
    this.rooms.set(snapshot.meta.code, snapshot);
    return true;
  }

  async delete(code: string): Promise<void> {
    this.rooms.delete(code);
  }

  async close(): Promise<void> {
    this.rooms.clear();
  }
}

export class MemoryMatchRepository implements MatchRepository {
  readonly finished = new Map<string, MatchFinishInput>();

  constructor(private readonly users?: UserStore) {}

  async persistMatchFinish(input: MatchFinishInput): Promise<void> {
    if (this.finished.has(input.matchId)) {
      return;
    }
    this.finished.set(input.matchId, input);
    if (!this.users) {
      return;
    }
    const playedSeconds = Math.max(0, Math.round((input.finishedAt - input.startedAt) / 1000));
    for (const participant of input.participants) {
      if (!participant.userId || !participant.team || participant.role === 'spectator') {
        continue;
      }
      await this.users.incrementStats(participant.userId, {
        gameId: input.gameId,
        playedSeconds,
        gamesPlayed: 1,
        wins: input.winner === participant.team ? 1 : 0,
        captainGames: participant.role === 'captain' ? 1 : 0,
        guesserGames: participant.role === 'operative' ? 1 : 0,
      });
    }
  }

  async close(): Promise<void> {
    this.finished.clear();
  }
}
