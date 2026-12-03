import { randomInt, randomUUID } from 'node:crypto';

import type {
  ChatMessageDTO,
  ClientToServerEvents,
  DiceSides,
  HostAction,
  MemberUpdate,
  PlayerRole,
  RoomStateMessage,
  RoomStateReason,
  RoomSummaryDTO,
  SeatChange,
  ServerToClientEvents,
  Team,
  TimerConfigDTO,
  UpdateSettings,
} from '@tabletop/shared';
import type { DefaultEventsMap, Server, Socket } from 'socket.io';

import type { SecurityConfig } from '../config';
import type { StoredSession } from '../auth/session';
import { AppError } from '../errors';
import type { GameRuntime } from '../games/types';
import type { Persistence } from '../persistence';
import { publicProfile } from '../users/types';
import { SlidingWindowLimiter } from '../security/rate-limit';
import { RoomActor, type RoomActorDeps } from './room-actor';

export interface SocketData {
  session: StoredSession;
  roomCode?: string;
  /** hash(ip) текущего соединения; не покидает сервер. */
  ipHash?: string;
}

export type GameSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  DefaultEventsMap,
  SocketData
>;

export type GameServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  DefaultEventsMap,
  SocketData
>;

export interface RoomServiceOptions {
  runtime: GameRuntime<unknown, unknown>;
  persistence: Persistence;
  io: GameServer;
  security: SecurityConfig;
  now?: () => number;
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UNLOAD_MS = 15 * 60 * 1000;

function newRoomCode(): string {
  let code = '';
  for (let index = 0; index < 6; index += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(0, ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export class RoomService {
  private readonly actors = new Map<string, RoomActor>();
  private readonly sockets = new Map<string, Set<GameSocket>>();
  private readonly socketByPlayer = new Map<string, string>();
  private readonly unloadTimers = new Map<string, NodeJS.Timeout>();
  private readonly chatLimiter: SlidingWindowLimiter;

  constructor(private readonly options: RoomServiceOptions) {
    this.chatLimiter = new SlidingWindowLimiter(options.now);
  }

  async createRoom(
    host: {
      playerId: string;
      nickname: string;
      profile?: import('@tabletop/shared').PublicProfile | null;
      avatarUrl?: string | null;
    },
    settings: {
      mode: 'casual' | 'advanced';
      packSlugs?: readonly string[];
      timerConfig: TimerConfigDTO;
      privacy: 'public' | 'unlisted' | 'private';
    },
  ): Promise<RoomActor> {
    if (this.actors.size >= this.options.security.limits.maxRooms) {
      throw new AppError('ERR_RATE_LIMITED', 'Слишком много активных комнат, попробуйте позже', 429);
    }
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const code = newRoomCode();
      if (this.actors.has(code) || (await this.options.persistence.snapshots.get(code))) {
        continue;
      }
      const actor = RoomActor.create(
        { code, host, ...settings },
        this.actorDeps(),
      );
      this.actors.set(code, actor);
      await actor.join(
        host.playerId,
        host.nickname,
        undefined,
        host.profile ?? null,
        host.avatarUrl ?? null,
      );
      await this.syncPublicRoom(actor);
      return actor;
    }
    throw new AppError('ERR_ROOM_CODE_EXHAUSTED', 'Не удалось создать комнату, попробуйте ещё раз', 503);
  }

  async profileForUser(userId: string): Promise<import('@tabletop/shared').PublicProfile | null> {
    const user = await this.options.persistence.users.getById(userId);
    return user ? publicProfile(user) : null;
  }

  async updateProfileForUser(userId: string, profile: import('@tabletop/shared').PublicProfile): Promise<void> {
    for (const actor of this.actors.values()) {
      await actor.applyProfile(userId, profile).catch(() => undefined);
    }
  }

  async getRoom(code: string): Promise<RoomActor> {
    const normalized = code.toUpperCase();
    const existing = this.actors.get(normalized);
    if (existing) {
      return existing;
    }
    const snapshot = await this.options.persistence.snapshots.get(normalized);
    if (!snapshot) {
      throw new AppError('ERR_ROOM_NOT_FOUND', 'Комната не найдена', 404);
    }
    if (snapshot.version !== 1) {
      throw new AppError('ERR_ROOM_VERSION', 'Версия комнаты не поддерживается', 409);
    }
    if (this.actors.size >= this.options.security.limits.maxRooms) {
      throw new AppError('ERR_RATE_LIMITED', 'Сервер перегружен, попробуйте позже', 503);
    }
    const actor = new RoomActor(snapshot, this.actorDeps());
    this.actors.set(normalized, actor);
    actor.schedule();
    return actor;
  }

  async summary(code: string): Promise<RoomSummaryDTO> {
    const actor = await this.getRoom(code);
    const host = actor.memberList.find((member) => member.isHost);
    return {
      code: actor.code,
      gameId: actor.roomMeta.gameId,
      status: actor.roomMeta.status,
      mode: actor.roomMeta.mode,
      privacy: actor.roomMeta.privacy,
      hasPassword: actor.roomMeta.hasPassword,
      memberCount: actor.memberList.length,
      activeCount: actor.activeCount,
      hostNickname: host?.nickname ?? '—',
      ruleTags: actor.roomMeta.ruleTags ?? [],
    };
  }

  async listPublicRooms(): Promise<RoomSummaryDTO[]> {
    const raw = await this.options.persistence.publicRooms.listPublicRooms();
    const limit = this.options.security.limits.publicRoomList;
    const result: RoomSummaryDTO[] = [];
    for (const [code] of Object.entries(raw)) {
      if (result.length >= limit) {
        break;
      }
      const actor = await this.getRoom(code).catch(() => null);
      if (!actor || actor.roomMeta.privacy !== 'public') {
        await this.options.persistence.publicRooms.removePublicRoom(code);
        continue;
      }
      result.push(await this.summary(code));
    }
    return result;
  }

  async join(
    code: string,
    playerId: string,
    nickname: string,
    socket: GameSocket,
    ipHash?: string,
    profile?: import('@tabletop/shared').PublicProfile | null,
    avatarUrl?: string | null,
  ): Promise<{ state: RoomStateMessage; chat: ChatMessageDTO[] }> {
    const actor = await this.getRoom(code);
    if (socket.data.roomCode && socket.data.roomCode !== actor.code) {
      // Переход в другую комнату: корректно отключаемся от прежней, иначе
      // участник остаётся «connected» и продолжает держать её в памяти.
      await this.disconnect(socket);
      delete socket.data.roomCode;
    }
    // Сначала проверяем членство/бан в акторе: забаненный или лишний сокет
    // не должен попасть в Socket.IO-комнату и получать её broadcast.
    const state = await actor.join(playerId, nickname, ipHash, profile ?? null, avatarUrl);
    socket.data.roomCode = actor.code;
    this.registerSocket(playerId, socket);
    this.cancelUnload(actor.code);
    const chat = await this.options.persistence.chat.readChat(actor.code);
    return { state, chat: chat as ChatMessageDTO[] };
  }

  async disconnect(socket: GameSocket): Promise<void> {
    const code = socket.data.roomCode;
    const playerId = socket.data.session.playerId;
    if (!code) {
      return;
    }
    // Асинхронный хвост уже вытесненной вкладки — игнорируем.
    if (this.socketByPlayer.get(playerId) !== socket.id) {
      return;
    }
    this.unregisterSocket(playerId, socket);
    if (this.hasSockets(playerId)) {
      return;
    }
    const actor = this.actors.get(code);
    if (actor) {
      await actor.disconnect(playerId);
      this.scheduleUnload(code);
    }
  }

  async seat(code: string, playerId: string, change: SeatChange): Promise<RoomStateMessage> {
    const actor = await this.getRoom(code);
    return actor.seat(playerId, change);
  }

  async updateMember(code: string, playerId: string, update: MemberUpdate): Promise<RoomStateMessage> {
    const actor = await this.getRoom(code);
    return actor.updateMember(playerId, update);
  }

  async updateSettings(code: string, playerId: string, update: UpdateSettings): Promise<RoomStateMessage> {
    const actor = await this.getRoom(code);
    const state = await actor.updateSettings(playerId, update);
    await this.syncPublicRoom(actor);
    return state;
  }

  async hostAction(code: string, playerId: string, action: HostAction): Promise<RoomStateMessage> {
    const actor = await this.getRoom(code);
    return actor.hostAction(playerId, action);
  }

  async act(
    code: string,
    playerId: string,
    matchId: string,
    commandId: string,
    action: unknown,
  ): Promise<{ revision: number; status: 'accepted' | 'duplicate' }> {
    const actor = await this.getRoom(code);
    return actor.act(playerId, matchId, commandId, action);
  }

  async sendChat(code: string, playerId: string, text: string): Promise<ChatMessageDTO> {
    const actor = await this.getRoom(code);
    const decision = this.chatLimiter.consume(
      `${actor.code}:${playerId}`,
      this.options.security.limits.chatPerMinute,
      60_000,
    );
    if (!decision.allowed) {
      throw new AppError('ERR_RATE_LIMITED', 'Слишком часто пишете в чат', 429);
    }
    return actor.sendTextChat(playerId, text);
  }

  async sendClaim(
    code: string,
    playerId: string,
    commandId: string,
    matchId: string,
    cardIds: readonly string[],
    messageId?: string,
  ): Promise<ChatMessageDTO> {
    const decision = this.chatLimiter.consume(`${code}:${playerId}:claim`, 20, 60_000);
    if (!decision.allowed) {
      throw new AppError('ERR_RATE_LIMITED', 'Слишком часто отправляете клейм', 429);
    }
    const actor = await this.getRoom(code);
    return actor.sendClaimChat(playerId, commandId, matchId, cardIds, messageId);
  }

  async fullClearChat(
    code: string,
    playerId: string,
    commandId: string,
  ): Promise<import('@tabletop/shared').ChatClearedEvent> {
    const decision = this.chatLimiter.consume(`${code}:${playerId}:clear`, 10, 60_000);
    if (!decision.allowed) {
      throw new AppError('ERR_RATE_LIMITED', 'Слишком часто очищаете чат', 429);
    }
    const actor = await this.getRoom(code);
    return actor.fullClearChat(playerId, commandId);
  }

  async sendRoll(
    code: string,
    playerId: string,
    sides: DiceSides,
    count: number,
  ): Promise<ChatMessageDTO> {
    const decision = this.chatLimiter.consume(`${code}:${playerId}:rng`, 2, 6_000);
    if (!decision.allowed) {
      const waitSec = Math.max(1, Math.ceil((decision.retryAfterMs ?? 6_000) / 1000));
      throw new AppError('ERR_RATE_LIMITED', `Подождите ${waitSec} сек. перед следующим броском`, 429);
    }
    const actor = await this.getRoom(code);
    return actor.sendRollChat(playerId, sides, count);
  }

  async sendFlip(
    code: string,
    playerId: string,
  ): Promise<ChatMessageDTO> {
    const decision = this.chatLimiter.consume(`${code}:${playerId}:rng`, 2, 6_000);
    if (!decision.allowed) {
      const waitSec = Math.max(1, Math.ceil((decision.retryAfterMs ?? 6_000) / 1000));
      throw new AppError('ERR_RATE_LIMITED', `Подождите ${waitSec} сек. перед следующим броском`, 429);
    }
    const actor = await this.getRoom(code);
    return actor.sendFlipChat(playerId);
  }

  sendState(code: string, reason: RoomStateReason): void {
    const actor = this.actors.get(code);
    if (!actor) {
      return;
    }
    for (const member of actor.memberList) {
      if (!member.connected) {
        continue;
      }
      for (const socket of this.sockets.get(member.playerId) ?? []) {
        if (socket.connected) {
          socket.emit('room:state', actor.snapshotFor(member.playerId, reason));
        }
      }
    }
  }

  async close(): Promise<void> {
    for (const timer of this.unloadTimers.values()) {
      clearTimeout(timer);
    }
    this.unloadTimers.clear();
    await Promise.all([...this.actors.values()].map((actor) => actor.close()));
    this.actors.clear();
    this.sockets.clear();
    this.socketByPlayer.clear();
  }

  // ── Приватные ───────────────────────────────────────────────────────────

  private actorDeps(): RoomActorDeps {
    const persistence = this.options.persistence;
    return {
      runtime: this.options.runtime,
      snapshots: persistence.snapshots,
      matches: persistence.matches,
      outbox: persistence.outbox,
      actions: persistence.actions,
      broadcast: (code, reason) => this.sendState(code, reason),
      chat: persistence.chat,
      onChatMessage: (roomCode, message) => {
        this.options.io.to(`room:${roomCode}`).emit('chat:message', message as never);
      },
      onChatCleared: (roomCode, event) => {
        this.options.io.to(`room:${roomCode}`).emit('chat:cleared', event as never);
      },
      onClaimsRemoved: (roomCode, ids) => {
        this.options.io.to(`room:${roomCode}`).emit('chat:claims_removed', { ids } as never);
      },
      onMemberRemoved: (playerId, reason) => this.handleMemberRemoved(playerId, reason),
      banIpCooldownMs: this.options.security.banIpCooldownSeconds * 1000,
      commandQueueLimit: this.options.security.limits.commandQueue,
      ...(this.options.now ? { now: this.options.now } : {}),
    };
  }

  private handleMemberRemoved(playerId: string, reason: 'kicked' | 'banned'): void {
    const set = this.sockets.get(playerId);
    this.sockets.delete(playerId);
    this.socketByPlayer.delete(playerId);
    if (!set) {
      return;
    }
    const code = reason === 'banned' ? 'ERR_BANNED' : 'ERR_KICKED';
    const message = reason === 'banned' ? 'Вы забанены в этой комнате' : 'Вас исключили из комнаты';
    for (const socket of set) {
      socket.emit('system:error', { code, message });
      if (socket.data.roomCode) {
        void socket.leave(`room:${socket.data.roomCode}`);
      }
      // Небольшая задержка, чтобы клиент успел получить system:error до разрыва.
      setTimeout(() => socket.disconnect(true), 150);
    }
  }

  private registerSocket(playerId: string, socket: GameSocket): void {
    const previousSocketId = this.socketByPlayer.get(playerId);
    if (previousSocketId && previousSocketId !== socket.id) {
      const previous = this.options.io.sockets.sockets.get(previousSocketId);
      if (previous) {
        previous.emit('system:error', {
          code: 'ERR_SESSION_TAKEN_OVER',
          message: 'Сессия перехвачена в другой вкладке',
        });
        previous.disconnect(true);
      }
    }
    this.socketByPlayer.set(playerId, socket.id);
    let set = this.sockets.get(playerId);
    if (!set) {
      set = new Set();
      this.sockets.set(playerId, set);
    }
    set.add(socket);
    if (socket.data.roomCode) {
      void socket.join(`room:${socket.data.roomCode}`);
    }
  }

  private unregisterSocket(playerId: string, socket: GameSocket): void {
    if (this.socketByPlayer.get(playerId) === socket.id) {
      this.socketByPlayer.delete(playerId);
    }
    const set = this.sockets.get(playerId);
    if (set) {
      set.delete(socket);
      if (set.size === 0) {
        this.sockets.delete(playerId);
      }
    }
    if (socket.data.roomCode) {
      void socket.leave(`room:${socket.data.roomCode}`);
    }
  }

  private hasSockets(playerId: string): boolean {
    return (this.sockets.get(playerId)?.size ?? 0) > 0;
  }

  private activeSocketCount(code: string): number {
    let count = 0;
    for (const set of this.sockets.values()) {
      for (const socket of set) {
        if (socket.data.roomCode === code) {
          count += 1;
        }
      }
    }
    return count;
  }

  private scheduleUnload(code: string): void {
    this.cancelUnload(code);
    const timer = setTimeout(() => {
      void (async () => {
        const actor = this.actors.get(code);
        if (!actor) {
          return;
        }
        if (this.activeSocketCount(code) > 0) {
          this.scheduleUnload(code);
          return;
        }
        await actor.close();
        this.actors.delete(code);
        this.unloadTimers.delete(code);
      })();
    }, UNLOAD_MS);
    this.unloadTimers.set(code, timer);
    timer.unref?.();
  }

  private cancelUnload(code: string): void {
    const timer = this.unloadTimers.get(code);
    if (timer) {
      clearTimeout(timer);
      this.unloadTimers.delete(code);
    }
  }

  private async syncPublicRoom(actor: RoomActor): Promise<void> {
    if (actor.roomMeta.privacy === 'public') {
      await this.options.persistence.publicRooms.setPublicRoom(actor.code, {
        code: actor.code,
        gameId: actor.roomMeta.gameId,
        updatedAt: actor.roomMeta.updatedAt,
      });
    } else {
      await this.options.persistence.publicRooms.removePublicRoom(actor.code);
    }
  }
}
