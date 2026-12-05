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
import { normalizeRoomKey } from '@tabletop/shared';
import type { DefaultEventsMap, Server, Socket } from 'socket.io';
import type { FastifyBaseLogger } from 'fastify';

import type { RoomLifecycleConfig, SecurityConfig } from '../config';
import type { StoredSession } from '../auth/session';
import { AppError } from '../errors';
import type { GameRuntime } from '../games/types';
import type { Persistence } from '../persistence';
import { reconcileUserCosmetics } from '../users/cosmetics-sync';
import { publicProfile } from '../users/types';
import { SlidingWindowLimiter } from '../security/rate-limit';
import { serverMetrics } from '../observability';
import { RoomActor, type RoomActorDeps } from './room-actor';

export interface SocketData {
  session: StoredSession;
  roomCode?: string;
  /** hash(ip) текущего соединения; не покидает сервер. */
  ipHash?: string;
  /** hash(сессионного токена) для банов; не покидает сервер. */
  sessionHash?: string;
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
  runtimes?: Readonly<Record<string, GameRuntime<unknown, unknown>>>;
  persistence: Persistence;
  io: GameServer;
  security: SecurityConfig;
  lifecycle: RoomLifecycleConfig;
  logger?: FastifyBaseLogger;
  now?: () => number;
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UNLOAD_MS = 15 * 60 * 1000;
const SWEEP_INTERVAL_MS = 30_000;

function newRoomCode(): string {
  let code = '';
  for (let index = 0; index < 6; index += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(0, ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export class RoomService {
  private readonly actors = new Map<string, RoomActor>();
  private readonly inFlightHydrations = new Map<string, Promise<RoomActor>>();
  private readonly sockets = new Map<string, Set<GameSocket>>();
  private readonly socketByPlayer = new Map<string, string>();
  private readonly unloadTimers = new Map<string, NodeJS.Timeout>();
  private readonly hiddenRooms = new Set<string>();
  private readonly chatLimiter: SlidingWindowLimiter;
  private readonly creationLimiter: SlidingWindowLimiter;
  private readonly sweepTimer: NodeJS.Timeout;
  private draining = false;
  private maintenance = false;
  private maintenanceMessage = '';

  constructor(private readonly options: RoomServiceOptions) {
    this.chatLimiter = new SlidingWindowLimiter(options.now);
    this.creationLimiter = new SlidingWindowLimiter(options.now);
    this.sweepTimer = setInterval(() => void this.sweep(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref?.();
  }

  async createRoom(
    host: {
      playerId: string;
      nickname: string;
      creatorKey?: string;
      profile?: import('@tabletop/shared').PublicProfile | null;
      avatarUrl?: string | null;
    },
    settings: {
      gameId?: string;
      mode: 'casual' | 'advanced';
      packSlugs?: readonly string[];
      timerConfig: TimerConfigDTO;
      privacy: 'public' | 'unlisted' | 'private';
    },
  ): Promise<RoomActor> {
    const creatorKey = host.creatorKey ?? host.playerId;
    if (this.draining) {
      throw new AppError('ERR_DRAINING', 'Сервер готовится к перезапуску, создание комнат временно недоступно', 503);
    }
    if (this.maintenance) {
      throw new AppError('ERR_MAINTENANCE', 'Сервер на техобслуживании', 503);
    }
    if (!this.creationLimiter.consume(
      `creator:${creatorKey}`,
      this.options.security.limits.roomCreatePerHour,
      60 * 60 * 1000,
    ).allowed) {
      throw new AppError('ERR_RATE_LIMITED', 'Слишком много комнат за последний час', 429);
    }
    if (this.actors.size >= this.options.security.limits.maxRooms) {
      throw new AppError('ERR_RATE_LIMITED', 'Слишком много активных комнат, попробуйте позже', 429);
    }
    await this.closeCreatorOrphans(creatorKey);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const code = newRoomCode();
      if (this.actors.has(code) || (await this.options.persistence.snapshots.get(code))) {
        continue;
      }
      const actor = RoomActor.create(
        { code, host: { ...host, creatorKey }, ...settings },
        this.actorDeps(code, settings.gameId),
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
      this.options.logger?.child({ roomKey: code, gameId: actor.roomMeta.gameId }).info(
        { creatorKey: host.creatorKey ?? host.playerId },
        'room created',
      );
      return actor;
    }
    throw new AppError('ERR_ROOM_CODE_EXHAUSTED', 'Не удалось создать комнату, попробуйте ещё раз', 503);
  }

  async profileForUser(userId: string): Promise<import('@tabletop/shared').PublicProfile | null> {
    const user = await reconcileUserCosmetics(userId, {
      users: this.options.persistence.users,
      admin: this.options.persistence.admin,
      service: this,
    });
    return user ? publicProfile(user) : null;
  }

  async updateProfileForUser(userId: string, profile: import('@tabletop/shared').PublicProfile): Promise<void> {
    for (const actor of this.actors.values()) {
      await actor.applyProfile(userId, profile).catch(() => undefined);
    }
  }

  async getRoom(code: string): Promise<RoomActor> {
    const normalized = normalizeRoomKey(code);
    const existing = this.actors.get(normalized);
    if (existing) {
      return existing;
    }
    const inflight = this.inFlightHydrations.get(normalized);
    if (inflight) {
      return inflight;
    }
    const promise = (async () => {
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
      const actor = new RoomActor(snapshot, this.actorDeps(normalized, snapshot.meta.gameId));
      this.actors.set(normalized, actor);
      actor.schedule();
      return actor;
    })().finally(() => {
      this.inFlightHydrations.delete(normalized);
    });
    this.inFlightHydrations.set(normalized, promise);
    return promise;
  }

  async summary(code: string): Promise<RoomSummaryDTO> {
    const actor = await this.getRoom(code);
    const host = actor.memberList.find((member) => member.isHost);
    return {
      code: actor.code,
      gameId: actor.roomMeta.gameId,
      status: actor.roomMeta.status,
      kind: actor.roomMeta.kind,
      pinPriority: actor.roomMeta.pinPriority,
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
    return result.sort((left, right) => right.pinPriority - left.pinPriority);
  }

  async join(
    code: string,
    playerId: string,
    nickname: string,
    socket: GameSocket,
    ipHash?: string,
    profile?: import('@tabletop/shared').PublicProfile | null,
    avatarUrl?: string | null,
    sessionHash?: string,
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
    const state = await actor.join(playerId, nickname, ipHash, profile ?? null, avatarUrl, sessionHash);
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

  async extendIdle(code: string, playerId: string): Promise<void> {
    const actor = await this.getRoom(code);
    const member = actor.memberList.find((entry) => entry.playerId === playerId);
    if (!member) {
      throw new AppError('ERR_NOT_IN_ROOM', 'Сначала войдите в комнату');
    }
    const maxExtensions = actor.memberCount <= 1
      ? this.options.lifecycle.soloExtendLimit
      : Number.MAX_SAFE_INTEGER;
    actor.extendIdle(this.now(), maxExtensions);
    await this.syncPublicRoom(actor);
  }

  beginDrain(): { activeMatches: number } {
    this.draining = true;
    let activeMatches = 0;
    for (const actor of this.actors.values()) {
      if (actor.status === 'active') {
        activeMatches += 1;
      }
    }
    return { activeMatches };
  }

  metrics(): { roomsByGame: Record<string, number>; totalRooms: number; activeRooms: number } {
    const roomsByGame: Record<string, number> = {};
    let activeRooms = 0;
    for (const actor of this.actors.values()) {
      const gameId = actor.roomMeta.gameId;
      roomsByGame[gameId] = (roomsByGame[gameId] ?? 0) + 1;
      if (actor.status === 'active') activeRooms += 1;
    }
    return { roomsByGame, totalRooms: this.actors.size, activeRooms };
  }

  liveSocketCount(): number {
    let count = 0;
    for (const set of this.sockets.values()) {
      count += set.size;
    }
    return count;
  }

  adminRooms() {
    return [...this.actors.values()].map((actor) => ({
      key: actor.code,
      gameId: actor.roomMeta.gameId,
      status: actor.status,
      kind: actor.roomMeta.kind,
      privacy: actor.roomMeta.privacy,
      memberCount: actor.memberCount,
      connectedCount: actor.connectedMemberCount,
      hostNickname: actor.memberList.find((member) => member.isHost)?.nickname ?? '—',
      lastActivityAt: actor.idleSince,
      createdAt: actor.roomMeta.createdAt,
      pinPriority: actor.roomMeta.pinPriority,
    }));
  }

  adminRoomMembers(code: string) {
    const actor = this.actors.get(code);
    if (!actor) return null;
    return {
      key: actor.code,
      gameId: actor.roomMeta.gameId,
      members: actor.memberList.map((member) => ({
        ...member,
        userId: member.profile?.id ?? null,
        isAuthenticated: Boolean(member.profile),
      })),
    };
  }

  async adminCloseRoom(code: string, reason = ''): Promise<void> {
    if (reason) {
      this.options.io.to(`room:${code}`).emit('system:notice', {
        id: `close-${Date.now()}`,
        text: `Комната закрыта администратором${reason ? `: ${reason}` : ''}`,
        tone: 'warning',
      });
    }
    await this.deleteRoom(code);
  }

  announceRoom(code: string, text: string, tone: 'info' | 'warning'): void {
    this.options.io.to(`room:${code}`).emit('system:notice', {
      id: `notice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      tone,
    });
  }

  setMaintenance(enabled: boolean, message = ''): void {
    this.maintenance = enabled;
    this.maintenanceMessage = enabled ? message : '';
  }

  isMaintenance(): boolean {
    return this.maintenance;
  }

  maintenanceBanner(): string {
    return this.maintenanceMessage;
  }

  async adminModerate(code: string, targetPlayerId: string, action: 'kick' | 'ban'): Promise<void> {
    const actor = this.actors.get(code);
    if (!actor) {
      throw new AppError('ERR_ROOM_NOT_FOUND', 'Комната не найдена', 404);
    }
    await actor.adminModerate(targetPlayerId, action);
  }

  async adminSetPinned(code: string, pinned: boolean): Promise<void> {
    const actor = this.actors.get(code);
    if (!actor) throw new AppError('ERR_ROOM_NOT_FOUND', 'Комната не найдена', 404);
    await actor.adminSetPinned(pinned);
  }

  broadcast(text: string, tone: 'info' | 'warning'): void {
    this.options.io.emit('system:notice', {
      id: `notice-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      tone,
    });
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
    clearInterval(this.sweepTimer);
    for (const timer of this.unloadTimers.values()) {
      clearTimeout(timer);
    }
    this.unloadTimers.clear();
    this.hiddenRooms.clear();
    await Promise.all([...this.actors.values()].map((actor) => actor.close()));
    this.actors.clear();
    this.sockets.clear();
    this.socketByPlayer.clear();
  }

  // ── Приватные ───────────────────────────────────────────────────────────

  private now(): number {
    return this.options.now ? this.options.now() : Date.now();
  }

  /** Периодическая уборка бездействующих комнат. */
  private sweep(): void {
    const now = this.now();
    for (const actor of this.actors.values()) {
      void this.sweepActor(actor, now);
    }
  }

  private async sweepActor(actor: RoomActor, now: number): Promise<void> {
    const lifecycle = this.options.lifecycle;
    const idleMs = Math.max(0, now - actor.idleSince);
    const total = actor.memberCount;
    const status = actor.status;

    if (total === 0) {
      if (idleMs >= lifecycle.emptyUnloadMs) {
        serverMetrics.recordRoomClosure('empty');
        await this.unloadRoom(actor.code);
      }
      return;
    }

    if (total === 1 && status === 'lobby') {
      if (idleMs >= lifecycle.soloHideMs) {
        await this.hidePublicRoom(actor);
      } else {
        await this.showPublicRoom(actor);
      }
      if (idleMs >= lifecycle.soloCloseMs - lifecycle.idleWarnBeforeMs
        && idleMs < lifecycle.soloCloseMs) {
        this.emitIdleWarning(actor, now, 'solo', lifecycle.soloCloseMs);
      }
      if (idleMs >= lifecycle.soloCloseMs) {
        serverMetrics.recordRoomClosure('solo');
        await this.deleteRoom(actor.code);
      }
      return;
    }

    if (status === 'lobby') {
      if (idleMs >= lifecycle.lobbyCloseMs - lifecycle.idleWarnBeforeMs
        && idleMs < lifecycle.lobbyCloseMs) {
        this.emitIdleWarning(actor, now, 'lobby', lifecycle.lobbyCloseMs);
      }
      if (idleMs >= lifecycle.lobbyCloseMs) {
        serverMetrics.recordRoomClosure('lobby');
        await this.deleteRoom(actor.code);
      }
      return;
    }

    // active / finished, но без реальных ходов — застывшая партия.
    if (idleMs >= lifecycle.stuckGameCloseMs - lifecycle.idleWarnBeforeMs
      && idleMs < lifecycle.stuckGameCloseMs) {
      this.emitIdleWarning(actor, now, 'stuck_game', lifecycle.stuckGameCloseMs);
    }
    if (idleMs >= lifecycle.stuckGameCloseMs) {
      serverMetrics.recordRoomClosure('stuck_game');
      await this.deleteRoom(actor.code);
    }
  }

  private emitIdleWarning(
    actor: RoomActor,
    now: number,
    reason: 'solo' | 'lobby' | 'stuck_game',
    closeMs: number,
  ): void {
    const extendable = actor.idleExtensionCount < this.options.lifecycle.soloExtendLimit;
    this.options.io.to(`room:${actor.code}`).emit('room:idle_warning', {
      expiresAt: actor.idleSince + closeMs,
      extendable,
      reason,
    });
  }

  private async hidePublicRoom(actor: RoomActor): Promise<void> {
    if (actor.roomMeta.privacy !== 'public' || this.hiddenRooms.has(actor.code)) {
      return;
    }
    await this.options.persistence.publicRooms.removePublicRoom(actor.code);
    this.hiddenRooms.add(actor.code);
  }

  private async showPublicRoom(actor: RoomActor): Promise<void> {
    if (!this.hiddenRooms.has(actor.code)) {
      return;
    }
    this.hiddenRooms.delete(actor.code);
    await this.syncPublicRoom(actor);
  }

  /** Выгружает комнату из RAM (снапшот остаётся в сторе). */
  private async unloadRoom(code: string): Promise<void> {
    const actor = this.actors.get(code);
    if (!actor) {
      return;
    }
    this.cancelUnload(code);
    await actor.close();
    this.actors.delete(code);
    this.hiddenRooms.delete(code);
  }

  /** Удаляет комнату навсегда: RAM, снапшот и публичное лобби. */
  private async deleteRoom(code: string): Promise<void> {
    await this.unloadRoom(code);
    await this.options.persistence.snapshots.delete(code).catch(() => undefined);
    await this.options.persistence.publicRooms.removePublicRoom(code).catch(() => undefined);
  }

  /** Закрывает старые пустые/одиночные комнаты создателя перед новой комнатой. */
  private async closeCreatorOrphans(creatorKey: string): Promise<void> {
    for (const actor of [...this.actors.values()]) {
      if (actor.creatorKey === creatorKey && actor.memberCount <= 1) {
        serverMetrics.recordRoomClosure('creator_orphan');
        await this.deleteRoom(actor.code);
      }
    }
  }

  private runtimeFor(gameId?: string): GameRuntime<unknown, unknown> {
    if (gameId && this.options.runtimes && Object.prototype.hasOwnProperty.call(this.options.runtimes, gameId)) {
      return this.options.runtimes[gameId]!;
    }
    return this.options.runtime;
  }

  private actorDeps(code: string, gameId?: string): RoomActorDeps {
    const persistence = this.options.persistence;
    const runtime = this.runtimeFor(gameId);
    return {
      runtime,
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
      slotReleaseMs: this.options.lifecycle.slotReleaseMs,
      ...(this.options.logger
        ? { logger: this.options.logger.child({ roomKey: code, gameId: runtime.id }) }
        : {}),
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
