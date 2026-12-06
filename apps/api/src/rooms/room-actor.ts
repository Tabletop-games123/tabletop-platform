import { createHash, randomInt, randomUUID } from 'node:crypto';

import type { FastifyBaseLogger } from 'fastify';

import type {
  ChatClearedEvent,
  ChatMessageDTO,
  DiceSides,
  HostAction,
  LobbyJournalEntryDTO,
  MemberUpdate,
  PlayerRole,
  RoomMetaDTO,
  RoomMemberDTO,
  RoomStateMessage,
  RoomStateReason,
  SeatChange,
  Team,
  TimerConfigDTO,
  UpdateSettings,
} from '@tabletop/shared';
import {
  DEFAULT_BOARD_LAYOUT,
  DEFAULT_ROOM_SETTINGS,
  NicknameSchema,
  PlayerColorSchema,
  extractMentionsFromText,
  normalizeRuleTags,
} from '@tabletop/shared';

import { AppError } from '../errors';
import type { GameActor, GameRuntime, GameStepContext } from '../games/types';
import type { PublicProfile } from '@tabletop/shared';
import type {
  ActionsStore,
  ChatStore,
  MatchFinishInput,
  MatchRepository,
  OutboxStore,
  RoomSnapshot,
  SnapshotStore,
} from './types';
import { activeMembers, resolveSeat, validateStart } from './validation';
import { isHost } from './permissions';
import { entitlementsForProfile } from '../users/entitlements';

const DISCONNECT_GRACE_MS = 3_000;
const HOST_TRANSFER_MS = 60_000;
const COMMAND_CACHE_LIMIT = 200;
const ACTIONS_LIMIT = 500;
const PING_MIN_INTERVAL_MS = 300;

const MEMBER_COLORS = [
  '#f4a261', '#e76f51', '#e9c46a', '#2a9d8f',
  '#457b9d', '#a78bfa', '#f472b6', '#34d399',
];

export interface RoomActorDeps {
  runtime: GameRuntime<unknown, unknown>;
  snapshots: SnapshotStore;
  matches: MatchRepository;
  outbox: OutboxStore;
  actions: ActionsStore;
  broadcast(code: string, reason: RoomStateReason): void;
  onMemberRemoved?: (playerId: string, reason: 'kicked' | 'banned') => void;
  chat: ChatStore;
  onChatMessage?: (code: string, message: ChatMessageDTO) => void;
  onChatCleared?: (code: string, event: ChatClearedEvent) => void;
  onClaimsRemoved?: (code: string, ids: string[]) => void;
  now?: () => number;
  /** Временный карантин hash(ip) после бана; 0 — не включать. */
  banIpCooldownMs?: number;
  /** Предел операций в очереди актора до ERR_RATE_LIMITED. */
  commandQueueLimit?: number;
  /** Через сколько после обрыва освобождать слот (grace для возврата). */
  slotReleaseMs?: number;
  /** Дочерний Pino-логгер с roomKey/gameId. */
  logger?: FastifyBaseLogger;
}

export interface RoomCreateOptions {
  code: string;
  host: {
    playerId: string;
    nickname: string;
    creatorKey?: string;
    profile?: PublicProfile | null;
    avatarUrl?: string | null;
  };
  mode: 'casual' | 'advanced';
  packSlugs?: readonly string[];
  timerConfig: TimerConfigDTO;
  privacy: 'public' | 'unlisted' | 'private';
}

function clock(deps: RoomActorDeps): number {
  return deps.now ? deps.now() : Date.now();
}

function hashPayload(action: unknown): string {
  return createHash('sha256').update(JSON.stringify(action)).digest('hex');
}

export class RoomActor {
  private meta!: RoomMetaDTO;
  private members = new Map<string, RoomMemberDTO>();
  private bannedIds = new Set<string>();
  private bannedUserIds = new Set<string>();
  private bannedSessionHashes = new Set<string>();
  private bannedUserIdsByPlayer = new Map<string, string>();
  private bannedSessionHashesByPlayer = new Map<string, string>();
  private ipBans = new Map<string, number>();
  private memberIpHashes = new Map<string, string>();
  private memberUserIds = new Map<string, string>();
  private memberSessionHashes = new Map<string, string>();
  private lobbyJournal: LobbyJournalEntryDTO[] = [];
  private matchId!: string | null;
  private seed = 0;
  private gameState: unknown;
  private revision!: number;
  private persistedMatchFinished = false;
  private commandCache = new Map<string, { hash: string; revision: number }>();
  private queue: Promise<void> = Promise.resolve();
  private pendingOperations = 0;
  private deadlineTimer: NodeJS.Timeout | null = null;
  private deadlineAt: number | null = null;
  private deadlineToken = 0;
  private disconnectGraceTimers = new Map<string, NodeJS.Timeout>();
  private disconnectingPlayerIds = new Set<string>();
  private hostTransferTimer: NodeJS.Timeout | null = null;
  private disconnectSlotReleaseTimers = new Map<string, NodeJS.Timeout>();
  private lastPingAt = new Map<string, number>();
  private lastActivityAt = 0;
  private idleExtensions = 0;
  private _creatorKey = '';
  private startedAt = 0;
  private initialSnapshot: unknown = null;
  private actions: unknown[] = [];
  private chatSeq = 0;
  private everyoneCooldowns = new Map<string, number>();
  private chatCommands = new Map<string, {
    hash: string;
    message?: ChatMessageDTO;
    cleared?: ChatClearedEvent;
  }>();
  private closed = false;

  constructor(
    snapshot: RoomSnapshot,
    private readonly deps: RoomActorDeps,
  ) {
    this.hydrate(snapshot);
  }

  static create(options: RoomCreateOptions, deps: RoomActorDeps): RoomActor {
    const now = clock(deps);
    const autoStartHat = deps.runtime.id === 'hat';
    const initialSeed = autoStartHat ? randomInt(1, 2_147_483_647) : 0;
    const initialMatchId = autoStartHat ? randomUUID() : null;
    let initialGameState: unknown = null;
    if (autoStartHat) {
      const created = deps.runtime.create({
        seed: initialSeed,
        now,
        mode: options.mode,
        packSlugs: [...(options.packSlugs ?? DEFAULT_ROOM_SETTINGS.packSlugs)],
        timerConfig: options.timerConfig,
        initialCue: null,
        minCueSeq: 1,
      });
      initialGameState = deps.runtime.apply(
        created,
        {
          playerId: options.host.playerId,
          nickname: options.host.nickname,
          role: 'captain',
          team: 'red',
          isHost: true,
        },
        { type: 'hat_join_team', team: 'red' },
        { now },
      );
    }

    const snapshot: RoomSnapshot = {
      version: 1,
      meta: {
        code: options.code,
        gameId: deps.runtime.id,
        hostPlayerId: options.host.playerId,
        status: autoStartHat ? 'active' : 'lobby',
        kind: 'ephemeral',
        pinPriority: 0,
        mode: options.mode,
        packSlugs: [...(options.packSlugs ?? DEFAULT_ROOM_SETTINGS.packSlugs)],
        timerConfig: options.timerConfig,
        boardLayout: { ...DEFAULT_BOARD_LAYOUT },
        rolesLocked: DEFAULT_ROOM_SETTINGS.rolesLocked,
        chatEnabled: DEFAULT_ROOM_SETTINGS.chatEnabled,
        ruleTags: [...DEFAULT_ROOM_SETTINGS.ruleTags],
        privacy: options.privacy,
        hasPassword: false,
        createdAt: now,
        updatedAt: now,
      },
      members: [{
        playerId: options.host.playerId,
        nickname: options.host.nickname,
        role: 'captain',
        team: 'red',
        connected: false,
        isHost: true,
        color: MEMBER_COLORS[0]!,
        joinedAt: now,
        isAuthenticated: Boolean(options.host.profile),
        ...(options.host.profile ? { profile: options.host.profile } : {}),
        ...(options.host.avatarUrl ? { avatarUrl: options.host.avatarUrl } : {}),
      }],
      bannedIds: [],
      lobbyJournal: [],
      matchId: initialMatchId,
      seed: initialSeed,
      gameState: initialGameState,
      revision: 1,
      persistedMatchFinished: false,
      commandCache: {},
      lastActivityAt: now,
      creatorKey: options.host.creatorKey ?? options.host.playerId,
    };
    return new RoomActor(snapshot, deps);
  }

  get code(): string {
    return this.meta.code;
  }

  get status(): RoomMetaDTO['status'] {
    return this.meta.status;
  }

  get roomMeta(): RoomMetaDTO {
    return this.meta;
  }

  get memberList(): RoomMemberDTO[] {
    return [...this.members.values()].sort((a, b) => a.joinedAt - b.joinedAt);
  }

  get activeCount(): number {
    return activeMembers(this.memberList).length;
  }

  get connectedSocketCount(): number {
    return this.memberList.filter((member) => member.connected).length;
  }

  get idleSince(): number {
    return this.lastActivityAt;
  }

  get idleExtensionCount(): number {
    return this.idleExtensions;
  }

  get creatorKey(): string {
    return this._creatorKey;
  }

  get memberCount(): number {
    return this.members.size;
  }

  get connectedMemberCount(): number {
    return this.memberList.filter((member) => member.connected).length;
  }

  /** Продлевает бездействующую комнату. Возвращает, можно ли продлить ещё раз. */
  extendIdle(now: number, maxExtensions: number): { ok: boolean; extendable: boolean; expiresAt: number } {
    if (this.idleExtensions >= maxExtensions) {
      return { ok: false, extendable: false, expiresAt: this.lastActivityAt };
    }
    this.idleExtensions += 1;
    this.lastActivityAt = now;
    return { ok: true, extendable: this.idleExtensions < maxExtensions, expiresAt: now };
  }

  // ── Мутации ─────────────────────────────────────────────────────────────

  async join(
    playerId: string,
    nickname: string,
    ipHash?: string,
    profile?: PublicProfile | null,
    avatarUrl?: string | null,
    sessionHash?: string,
  ): Promise<RoomStateMessage> {
    return this.enqueueExternal(async () => {
      const now = clock(this.deps);
      this.pruneIpBans(now);
      if (this.bannedIds.has(playerId)) {
        throw new AppError('ERR_BANNED', 'Вы забанены в этой комнате');
      }
      if (profile?.id && this.bannedUserIds.has(profile.id)) {
        throw new AppError('ERR_BANNED', 'Вы забанены в этой комнате');
      }
      if (sessionHash && this.bannedSessionHashes.has(sessionHash)) {
        throw new AppError('ERR_BANNED', 'Вы забанены в этой комнате');
      }
      if (ipHash) {
        const bannedUntil = this.ipBans.get(ipHash);
        if (bannedUntil !== undefined) {
          if (bannedUntil > now) {
            throw new AppError('ERR_BANNED', 'Вы забанены в этой комнате');
          }
          this.ipBans.delete(ipHash);
        }
        this.memberIpHashes.set(playerId, ipHash);
      }
      if (profile?.id) {
        this.memberUserIds.set(playerId, profile.id);
      }
      if (sessionHash) {
        this.memberSessionHashes.set(playerId, sessionHash);
      }

      this.cancelDisconnectGrace(playerId);
      this.cancelSlotRelease(playerId);
      this.disconnectingPlayerIds.delete(playerId);

      const existing = this.members.get(playerId);
      let members: RoomMemberDTO[];
      if (existing) {
        members = this.memberList.map((member) => (
          member.playerId === playerId
            ? {
                ...member,
                nickname: profile?.displayName ?? nickname,
                connected: true,
                isAuthenticated: Boolean(profile),
                profile: profile ?? null,
                ...(avatarUrl ? { avatarUrl } : {}),
              }
            : member
        ));
      } else {
        if (this.members.size >= 16) {
          throw new AppError('ERR_ROOM_FULL', 'В комнате уже слишком много участников');
        }
        const color = MEMBER_COLORS[this.members.size % MEMBER_COLORS.length]!;
        members = [...this.memberList, {
          playerId,
          nickname,
          role: 'spectator',
          team: null,
          connected: true,
          isHost: false,
          color,
          joinedAt: now,
          isAuthenticated: Boolean(profile),
          ...(profile ? { profile } : {}),
          ...(avatarUrl ? { avatarUrl } : {}),
        }];
      }

      const snapshot = this.buildSnapshot({
        meta: { ...this.meta, updatedAt: now },
        members,
        lobbyJournal: this.lobbyJournal,
        revision: this.revision + 1,
      });
      await this.commit(snapshot, 'join');

      if (playerId === this.meta.hostPlayerId) {
        this.scheduleHostTransfer();
      }

      return this.snapshotFor(playerId, 'join');
    });
  }

  async applyProfile(userId: string, profile: PublicProfile): Promise<void> {
    await this.enqueue(async () => {
      const member = this.memberList.find((entry) => entry.profile?.id === userId);
      if (!member) return;
      const now = clock(this.deps);
      const members = this.memberList.map((entry) => (
        entry.playerId === member.playerId
          ? { ...entry, nickname: profile.displayName, isAuthenticated: true, profile }
          : entry
      ));
      const snapshot = this.buildSnapshot({
        meta: { ...this.meta, updatedAt: now },
        members,
        revision: this.revision + 1,
      });
      await this.commit(snapshot, 'settings');
    });
  }

  async disconnect(playerId: string): Promise<void> {
    await this.enqueue(async () => {
      const member = this.members.get(playerId);
      if (!member || !member.connected) {
        return;
      }
      const now = clock(this.deps);
      const members = this.memberList.map((entry) => (
        entry.playerId === playerId ? { ...entry, connected: false } : entry
      ));
      this.disconnectingPlayerIds.add(playerId);
      const snapshot = this.buildSnapshot({
        meta: { ...this.meta, updatedAt: now },
        members,
        revision: this.revision + 1,
      });
      await this.commit(snapshot, 'presence');
      this.scheduleDisconnectGrace(playerId);
      this.scheduleSlotRelease(playerId);
      this.scheduleHostTransfer();
    });
  }

  async seat(playerId: string, change: SeatChange): Promise<RoomStateMessage> {
    return this.enqueueExternal(async () => {
      const actor = this.requireMember(playerId);
      this.touchActivity(clock(this.deps));
      const isHostPlayer = isHost(actor, this.meta.hostPlayerId);
      const selfTarget = change.action !== 'free_captain' && change.targetPlayerId === playerId;

      if (change.action === 'free_captain') {
        if (!isHostPlayer) {
          if (this.meta.rolesLocked) {
            throw new AppError('ERR_ROLES_LOCKED', 'Слоты закрыты, роли меняет только хост');
          }
          if (actor.role !== 'captain' || actor.team !== change.team) {
            throw new AppError('ERR_FORBIDDEN', 'Освобождать слот может только хост или капитан');
          }
        }
        return this.freeCaptain(change.team);
      }

      const target = this.members.get(change.targetPlayerId);
      if (!target) {
        throw new AppError('ERR_NOT_IN_ROOM', 'Участник не найден');
      }

      if (!isHostPlayer && !selfTarget) {
        throw new AppError('ERR_FORBIDDEN', 'Менять роль другого игрока может только хост');
      }
      if (!isHostPlayer && this.meta.rolesLocked) {
        throw new AppError('ERR_ROLES_LOCKED', 'Слоты закрыты, роли меняет только хост');
      }

      if (change.action === 'set_slot') {
        const seat = resolveSeat(this.memberList, change.targetPlayerId, change.role, change.team);
        const now = clock(this.deps);
        const members = this.memberList.map((member) => (
          member.playerId === change.targetPlayerId
            ? { ...member, role: seat.role, team: seat.team }
            : member
        ));
        await this.commit(this.buildSnapshot({
          meta: { ...this.meta, updatedAt: now },
          members,
          revision: this.revision + 1,
        }), 'seat');
        await this.resyncGame(now);
        return this.snapshotFor(change.targetPlayerId, 'seat');
      }

      if (change.action === 'set_role') {
        return this.setRole(change.targetPlayerId, change.role);
      }
      return this.setTeam(change.targetPlayerId, change.team);
    });
  }

  async updateMember(playerId: string, update: MemberUpdate): Promise<RoomStateMessage> {
    return this.enqueueExternal(async () => {
      this.requireMember(playerId);
      this.touchActivity(clock(this.deps));
      const selfTarget = update.targetPlayerId === playerId;
      // Ник и цвет меняет только сам игрок, даже если он хост.
      if (!selfTarget) {
        throw new AppError('ERR_FORBIDDEN', 'Менять ник и цвет можно только у себя');
      }
      const target = this.members.get(update.targetPlayerId);
      if (!target) {
        throw new AppError('ERR_NOT_IN_ROOM', 'Участник не найден');
      }

      const now = clock(this.deps);
      let members = this.memberList;
      let lobbyJournal = this.lobbyJournal;

      if (update.action === 'rename') {
        const parsed = NicknameSchema.safeParse(update.name);
        if (!parsed.success) {
          throw new AppError('ERR_INVALID_PAYLOAD', 'Никнейм не может быть пустым');
        }
        const clean = parsed.data;
        const oldName = target.nickname;
        members = members.map((entry) => (
          entry.playerId === update.targetPlayerId ? { ...entry, nickname: clean } : entry
        ));
        if (oldName !== clean) {
          lobbyJournal = this.appendJournal(lobbyJournal, 'MEMBER_RENAMED', { oldName, newName: clean }, now);
        }
      } else {
        const color = PlayerColorSchema.parse(update.color);
        members = members.map((entry) => (
          entry.playerId === update.targetPlayerId ? { ...entry, color } : entry
        ));
      }

      const snapshot = this.buildSnapshot({
        meta: { ...this.meta, updatedAt: now },
        members,
        lobbyJournal,
        revision: this.revision + 1,
      });
      await this.commit(snapshot, 'settings');
      return this.snapshotFor(playerId, 'settings');
    });
  }

  async updateSettings(playerId: string, update: UpdateSettings): Promise<RoomStateMessage> {
    return this.enqueueExternal(async () => {
      this.requireHost(playerId);
      this.touchActivity(clock(this.deps));
      const now = clock(this.deps);

      const modeChanged = update.mode !== undefined && update.mode !== this.meta.mode;
      const packsChanged = update.packSlugs !== undefined
        && update.packSlugs.join('\u0000') !== this.meta.packSlugs.join('\u0000');
      const nextTimerConfig = update.timerConfig
        ? {
            enabled: update.timerConfig.enabled ?? this.meta.timerConfig.enabled,
            firstCaptainSeconds: update.timerConfig.firstCaptainSeconds ?? this.meta.timerConfig.firstCaptainSeconds,
            captainSeconds: update.timerConfig.captainSeconds ?? this.meta.timerConfig.captainSeconds,
            guessSeconds: update.timerConfig.guessSeconds ?? this.meta.timerConfig.guessSeconds,
            correctBonusSeconds: update.timerConfig.correctBonusSeconds ?? this.meta.timerConfig.correctBonusSeconds,
          }
        : this.meta.timerConfig;
      const timerChanged = nextTimerConfig.enabled !== this.meta.timerConfig.enabled
        || nextTimerConfig.firstCaptainSeconds !== this.meta.timerConfig.firstCaptainSeconds
        || nextTimerConfig.captainSeconds !== this.meta.timerConfig.captainSeconds
        || nextTimerConfig.guessSeconds !== this.meta.timerConfig.guessSeconds
        || nextTimerConfig.correctBonusSeconds !== this.meta.timerConfig.correctBonusSeconds;
      const currentLayout = this.meta.boardLayout ?? DEFAULT_BOARD_LAYOUT;
      const nextLayout = update.boardLayout
        ? { starting: update.boardLayout.starting, second: update.boardLayout.second }
        : currentLayout;
      const layoutChanged = nextLayout.starting !== currentLayout.starting
        || nextLayout.second !== currentLayout.second;

      let meta = { ...this.meta };
      let lobbyJournal = this.lobbyJournal;

      if (update.rolesLocked !== undefined && update.rolesLocked !== meta.rolesLocked) {
        lobbyJournal = this.appendJournal(lobbyJournal, 'ROLES_LOCK_TOGGLED', { enabled: update.rolesLocked }, now);
      }
      if (update.chatEnabled !== undefined && update.chatEnabled !== meta.chatEnabled) {
        lobbyJournal = this.appendJournal(lobbyJournal, 'CHAT_TOGGLED', { enabled: update.chatEnabled }, now);
      }

      meta = {
        ...meta,
        mode: update.mode ?? meta.mode,
        packSlugs: update.packSlugs ? [...update.packSlugs] : meta.packSlugs,
        timerConfig: update.timerConfig
          ? {
              enabled: update.timerConfig.enabled ?? meta.timerConfig.enabled,
              firstCaptainSeconds: update.timerConfig.firstCaptainSeconds ?? meta.timerConfig.firstCaptainSeconds,
              captainSeconds: update.timerConfig.captainSeconds ?? meta.timerConfig.captainSeconds,
              guessSeconds: update.timerConfig.guessSeconds ?? meta.timerConfig.guessSeconds,
              correctBonusSeconds: update.timerConfig.correctBonusSeconds ?? meta.timerConfig.correctBonusSeconds,
            }
          : meta.timerConfig,
        boardLayout: nextLayout,
        rolesLocked: update.rolesLocked ?? meta.rolesLocked,
        chatEnabled: update.chatEnabled ?? meta.chatEnabled,
        ruleTags: update.ruleTags !== undefined ? normalizeRuleTags(update.ruleTags) : (meta.ruleTags ?? []),
        privacy: update.privacy ?? meta.privacy,
        updatedAt: now,
      };

      // Смена mode/timerConfig/boardLayout начинает новую партию с сохранением составов (только если матч активен).
      const shouldRestart = modeChanged || packsChanged || timerChanged || layoutChanged;

      let snapshot: RoomSnapshot;
      if (shouldRestart && this.meta.status === 'active') {
        const next = this.startNewGameState(now, meta.mode, meta.timerConfig, true, meta.boardLayout);
        await this.deps.actions.clearActions(this.code).catch(() => undefined);
        await this.clearClaims();
        this.beginMatch(next.seed, meta.mode, meta.timerConfig, now);
        snapshot = this.buildSnapshot({
          meta: { ...meta, status: 'active' },
          matchId: next.matchId,
          seed: next.seed,
          gameState: next.state,
          revision: this.revision + 1,
          persistedMatchFinished: false,
          commandCache: {},
          lobbyJournal,
        });
      } else {
        snapshot = this.buildSnapshot({
          meta,
          lobbyJournal,
          revision: this.revision + 1,
        });
      }

      await this.commit(snapshot, 'settings');
      return this.snapshotFor(playerId, 'settings');
    });
  }

  async hostAction(playerId: string, action: HostAction): Promise<RoomStateMessage> {
    return this.enqueueExternal(async () => {
      const actor = this.requireMember(playerId);
      if (!isHost(actor, this.meta.hostPlayerId)) {
        throw new AppError('ERR_FORBIDDEN', 'Это действие доступно только хосту');
      }
      const now = clock(this.deps);
      this.touchActivity(now);

      if (action.action === 'transfer_host') {
        if (action.targetPlayerId === playerId) {
          throw new AppError('ERR_INVALID_ACTION', 'Хост не может передать права сам себе');
        }
        if (this.bannedIds.has(action.targetPlayerId)) {
          throw new AppError('ERR_FORBIDDEN', 'Нельзя передать хоста забаненному игроку');
        }
        return this.transferHostTo(action.targetPlayerId, 'HOST_TRANSFERRED');
      }

      if (action.action === 'kick' || action.action === 'ban') {
        if (action.targetPlayerId === playerId) {
          throw new AppError('ERR_INVALID_ACTION', 'Хост не может исключить сам себя');
        }
        const target = this.members.get(action.targetPlayerId);
        if (!target) {
          throw new AppError('ERR_NOT_IN_ROOM', 'Участник не найден');
        }
        const members = this.memberList.filter((entry) => entry.playerId !== action.targetPlayerId);
        let bannedIds = [...this.bannedIds];
        let bannedUserIds = [...this.bannedUserIds];
        let bannedSessionHashes = [...this.bannedSessionHashes];
        if (action.action === 'ban') {
          if (!bannedIds.includes(action.targetPlayerId)) {
            bannedIds.push(action.targetPlayerId);
          }
          const targetUserId = target.profile?.id ?? this.memberUserIds.get(action.targetPlayerId);
          const targetSessionHash = this.memberSessionHashes.get(action.targetPlayerId);
          if (targetUserId) {
            if (!bannedUserIds.includes(targetUserId)) bannedUserIds.push(targetUserId);
            this.bannedUserIdsByPlayer.set(action.targetPlayerId, targetUserId);
          }
          if (targetSessionHash) {
            if (!bannedSessionHashes.includes(targetSessionHash)) {
              bannedSessionHashes.push(targetSessionHash);
            }
            this.bannedSessionHashesByPlayer.set(action.targetPlayerId, targetSessionHash);
          }
          this.recordIpBan(action.targetPlayerId, now);
        } else {
          this.memberIpHashes.delete(action.targetPlayerId);
        }
        this.memberUserIds.delete(action.targetPlayerId);
        this.memberSessionHashes.delete(action.targetPlayerId);
        this.lastPingAt.delete(action.targetPlayerId);
        const code = action.action === 'kick' ? 'MEMBER_KICKED' : 'MEMBER_BANNED';
        const lobbyJournal = this.appendJournal(this.lobbyJournal, code, { nickname: target.nickname }, now);
        const snapshot = this.buildSnapshot({
          meta: { ...this.meta, updatedAt: now },
          members,
          bannedIds,
          bannedUserIds,
          bannedSessionHashes,
          lobbyJournal,
          revision: this.revision + 1,
        });
        await this.commit(snapshot, 'presence');
        this.deps.onMemberRemoved?.(action.targetPlayerId, action.action === 'ban' ? 'banned' : 'kicked');
        return this.snapshotFor(playerId, 'presence');
      }

      if (action.action === 'unban') {
        if (!this.bannedIds.has(action.targetPlayerId)) {
          return this.snapshotFor(playerId, 'resync');
        }
        const bannedIds = this.bannedIds;
        bannedIds.delete(action.targetPlayerId);
        const bannedUserId = this.bannedUserIdsByPlayer.get(action.targetPlayerId);
        if (bannedUserId) {
          this.bannedUserIds.delete(bannedUserId);
          this.bannedUserIdsByPlayer.delete(action.targetPlayerId);
        }
        const bannedSessionHash = this.bannedSessionHashesByPlayer.get(action.targetPlayerId);
        if (bannedSessionHash) {
          this.bannedSessionHashes.delete(bannedSessionHash);
          this.bannedSessionHashesByPlayer.delete(action.targetPlayerId);
        }
        this.releaseIpBan(action.targetPlayerId);
        this.memberIpHashes.delete(action.targetPlayerId);
        const lobbyJournal = this.appendJournal(this.lobbyJournal, 'MEMBER_UNBANNED', { playerId: action.targetPlayerId }, now);
        const snapshot = this.buildSnapshot({
          meta: { ...this.meta, updatedAt: now },
          bannedIds: [...bannedIds],
          lobbyJournal,
          revision: this.revision + 1,
        });
        await this.commit(snapshot, 'presence');
        return this.snapshotFor(playerId, 'presence');
      }

      if (action.action === 'new_game') {
        if (this.meta.status === 'lobby') {
          const check = validateStart(this.memberList, this.deps.runtime);
          if (!check.ok) {
            throw new AppError('ERR_ROSTER_INVALID', check.reason ?? 'Состав не готов');
          }
        }
        const members = this.meta.status === 'lobby'
          ? this.memberList
          : this.shuffleTeams(this.memberList);
        const next = this.startNewGameState(now, this.meta.mode, this.meta.timerConfig, true, this.meta.boardLayout);
        const snapshot = this.buildSnapshot({
          meta: { ...this.meta, status: 'active', updatedAt: now },
          members,
          matchId: next.matchId,
          seed: next.seed,
          gameState: next.state,
          revision: this.revision + 1,
          persistedMatchFinished: false,
          commandCache: {},
          lobbyJournal: this.lobbyJournal,
        });
        await this.commit(snapshot, 'start');
        await this.clearActions();
        await this.clearClaims();
        this.beginMatch(next.seed, this.meta.mode, this.meta.timerConfig, now);
        await this.settleEmptyTeams(now);
        return this.snapshotFor(playerId, 'start');
      }

      if (action.action === 'reshuffle_words') {
        if (this.meta.status !== 'active' || !this.gameState) {
          throw new AppError('ERR_MATCH_NOT_ACTIVE', 'Партия ещё не начата');
        }
        const next = this.reshuffleWordsState(this.gameState, now);
        const snapshot = this.buildSnapshot({
          meta: { ...this.meta, updatedAt: now },
          matchId: randomUUID(),
          seed: next.seed,
          gameState: next.state,
          revision: this.revision + 1,
          persistedMatchFinished: false,
          commandCache: {},
        });
        await this.commit(snapshot, 'settings');
        await this.clearActions();
        await this.clearClaims();
        this.beginMatch(next.seed, this.meta.mode, this.meta.timerConfig, now);
        return this.snapshotFor(playerId, 'settings');
      }

      throw new AppError('ERR_INVALID_ACTION', 'Неизвестное действие хоста');
    });
  }

  /** Модерация из админки: без проверки хоста. */
  async adminModerate(targetPlayerId: string, action: 'kick' | 'ban'): Promise<void> {
    await this.enqueueExternal(async () => {
      const target = this.members.get(targetPlayerId);
      if (!target) {
        throw new AppError('ERR_NOT_IN_ROOM', 'Участник не найден');
      }
      const now = clock(this.deps);
      const members = this.memberList.filter((entry) => entry.playerId !== targetPlayerId);
      let bannedIds = [...this.bannedIds];
      let bannedUserIds = [...this.bannedUserIds];
      let bannedSessionHashes = [...this.bannedSessionHashes];
      if (action === 'ban') {
        if (!bannedIds.includes(targetPlayerId)) bannedIds.push(targetPlayerId);
        const userId = target.profile?.id ?? this.memberUserIds.get(targetPlayerId);
        const sessionHash = this.memberSessionHashes.get(targetPlayerId);
        if (userId) {
          if (!bannedUserIds.includes(userId)) bannedUserIds.push(userId);
          this.bannedUserIdsByPlayer.set(targetPlayerId, userId);
        }
        if (sessionHash) {
          if (!bannedSessionHashes.includes(sessionHash)) bannedSessionHashes.push(sessionHash);
          this.bannedSessionHashesByPlayer.set(targetPlayerId, sessionHash);
        }
        this.recordIpBan(targetPlayerId, now);
      }
      this.memberUserIds.delete(targetPlayerId);
      this.memberSessionHashes.delete(targetPlayerId);
      if (action !== 'ban') {
        this.memberIpHashes.delete(targetPlayerId);
      }
      this.lastPingAt.delete(targetPlayerId);
      const lobbyJournal = this.appendJournal(
        this.lobbyJournal,
        action === 'ban' ? 'MEMBER_BANNED' : 'MEMBER_KICKED',
        { nickname: target.nickname },
        now,
      );
      await this.commit(this.buildSnapshot({
        meta: { ...this.meta, updatedAt: now },
        members,
        bannedIds,
        bannedUserIds,
        bannedSessionHashes,
        lobbyJournal,
        revision: this.revision + 1,
      }), 'presence');
      if (targetPlayerId === this.meta.hostPlayerId) {
        await this.transferHostToNextConnected();
      }
      this.deps.onMemberRemoved?.(targetPlayerId, action === 'ban' ? 'banned' : 'kicked');
    });
  }

  async adminSetPinned(pinned: boolean): Promise<void> {
    await this.enqueueExternal(async () => {
      const now = clock(this.deps);
      const pinPriority = pinned ? Math.max(100, this.meta.pinPriority) : 0;
      await this.commit(this.buildSnapshot({
        meta: { ...this.meta, pinPriority, updatedAt: now },
        revision: this.revision + 1,
      }), 'settings');
    });
  }

  async act(
    playerId: string,
    matchId: string,
    commandId: string,
    action: unknown,
  ): Promise<{ revision: number; status: 'accepted' | 'duplicate' }> {
    return this.enqueueExternal(async () => {
      if (this.meta.status !== 'active' || !this.gameState) {
        throw new AppError('ERR_MATCH_NOT_ACTIVE', 'Матч ещё не начат');
      }
      if (!this.matchId || matchId !== this.matchId) {
        throw new AppError('ERR_MATCH_MISMATCH', 'Это действие относится к другому матчу');
      }
      const member = this.requireMember(playerId);
      if (!member.connected) {
        throw new AppError('ERR_NOT_CONNECTED', 'Переподключитесь к комнате');
      }

      const cacheKey = `${playerId}:${commandId}`;
      const payloadHash = hashPayload(action);
      const cached = this.commandCache.get(cacheKey);
      if (cached) {
        if (cached.hash === payloadHash) {
          return { revision: cached.revision, status: 'duplicate' };
        }
        throw new AppError('ERR_INVALID_ACTION', 'commandId повторён с другим payload');
      }

      const actionType = action && typeof action === 'object' && 'type' in action
        ? String(action.type)
        : '';

      const actor: GameActor = {
        playerId: member.playerId,
        nickname: member.nickname,
        role: member.role,
        team: member.team,
        isHost: member.playerId === this.meta.hostPlayerId,
        rolesLocked: this.meta.rolesLocked,
      };

      const now = clock(this.deps);
      if (actionType === 'toggle_ping' || actionType === 'ping_card') {
        const last = this.lastPingAt.get(playerId) ?? 0;
        if (now - last < PING_MIN_INTERVAL_MS) {
          // Антиспам: частые пинги молча игнорируем, без ошибки на клиенте.
          return { revision: this.revision, status: 'accepted' };
        }
        this.lastPingAt.set(playerId, now);
      }
      const isPingAction = actionType === 'toggle_ping' || actionType === 'ping_card';
      let nextGameState: unknown;
      try {
        nextGameState = this.deps.runtime.apply(this.gameState, actor, action, this.gameContext(now));
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
          ? error.code
          : null;
        // Пинг на перезарядке — не ошибка для клиента: молча подтверждаем
        // без мутации состояния, как и троттлинг частых пингов выше.
        if (isPingAction && code === 'ERR_PING_COOLDOWN') {
          return { revision: this.revision, status: 'accepted' };
        }
        if (code) {
          throw new AppError(code, error instanceof Error ? error.message : undefined);
        }
        throw error;
      }

      const nextCache = new Map(this.commandCache);
      nextCache.set(cacheKey, { hash: payloadHash, revision: this.revision + 1 });
      this.trimCommandCache(nextCache);

      const finished = this.deps.runtime.isFinished(nextGameState);
      const nextMeta = {
        ...this.meta,
        status: finished ? 'finished' as const : 'active' as const,
        ...(finished ? { rolesLocked: false } : {}),
        updatedAt: now,
      };

      this.touchActivity(now);
      this.deps.logger?.child({ userId: member.profile?.id ?? playerId }).debug(
        { roomKey: this.code, gameId: this.meta.gameId, actionType },
        'game action',
      );
      const snapshot = this.buildSnapshot({
        meta: nextMeta,
        gameState: nextGameState,
        revision: this.revision + 1,
        commandCache: Object.fromEntries(nextCache),
      });
      await this.commit(snapshot, finished ? 'finish' : 'command');

      await this.appendAction({ action, actorId: playerId });

      if (finished) {
        await this.persistMatchFinish(now);
      } else {
        await this.settleEmptyTeams(now);
      }

      return { revision: this.revision, status: 'accepted' };
    });
  }

  // ── Чат ─────────────────────────────────────────────────────────────────

  async sendTextChat(playerId: string, text: string): Promise<ChatMessageDTO> {
    return this.enqueueExternal(async () => {
      const member = this.requireMember(playerId);
      this.touchActivity(clock(this.deps));
      if (!this.meta.chatEnabled) {
        throw new AppError('ERR_CHAT_DISABLED', 'Чат отключён хостом');
      }
      const now = clock(this.deps);
      const { sanitizedText, mentions } = extractMentionsFromText(text, {
        validUserIds: new Set(this.members.keys()),
        senderTeam: member.team,
      });
      if (mentions.everyone) {
        const lastEveryoneAt = this.everyoneCooldowns.get(playerId) ?? 0;
        const elapsed = now - lastEveryoneAt;
        if (elapsed < 15_000) {
          const waitSec = Math.max(1, Math.ceil((15_000 - elapsed) / 1000));
          throw new AppError('ERR_RATE_LIMITED', `Подождите ${waitSec} сек. перед следующим @everyone`, 429);
        }
        this.everyoneCooldowns.set(playerId, now);
      }
      const hasMentions = mentions.userIds.length > 0 || mentions.everyone || mentions.teamId !== null;
      const message: ChatMessageDTO = {
        kind: 'text',
        id: randomUUID(),
        seq: await this.nextChatSeq(),
        ts: now,
        senderId: playerId,
        senderName: member.nickname,
        teamAtSend: member.team ?? 'spectator',
        text: sanitizedText.slice(0, 100),
        ...(hasMentions ? { mentions } : {}),
      };
      await this.appendChat(message);
      return message;
    });
  }

  async sendRollChat(playerId: string, sides: DiceSides, count: number): Promise<ChatMessageDTO> {
    return this.enqueueExternal(async () => {
      const member = this.requireMember(playerId);
      if (!this.meta.chatEnabled) {
        throw new AppError('ERR_CHAT_DISABLED', 'Чат отключён хостом');
      }
      const results = Array.from({ length: count }, () => randomInt(1, sides + 1));
      const total = results.reduce((sum, value) => sum + value, 0);
      const message: ChatMessageDTO = {
        kind: 'dice_roll',
        id: randomUUID(),
        seq: await this.nextChatSeq(),
        ts: clock(this.deps),
        senderId: playerId,
        senderName: member.nickname,
        teamAtSend: member.team ?? 'spectator',
        payload: { sides, results, total },
      };
      await this.appendChat(message);
      return message;
    });
  }

  async sendFlipChat(playerId: string): Promise<ChatMessageDTO> {
    return this.enqueueExternal(async () => {
      const member = this.requireMember(playerId);
      if (!this.meta.chatEnabled) {
        throw new AppError('ERR_CHAT_DISABLED', 'Чат отключён хостом');
      }
      const result: 'heads' | 'tails' = randomInt(0, 2) === 0 ? 'heads' : 'tails';
      const message: ChatMessageDTO = {
        kind: 'coin_flip',
        id: randomUUID(),
        seq: await this.nextChatSeq(),
        ts: clock(this.deps),
        senderId: playerId,
        senderName: member.nickname,
        teamAtSend: member.team ?? 'spectator',
        payload: { result },
      };
      await this.appendChat(message);
      return message;
    });
  }

  async sendClaimChat(
    playerId: string,
    commandId: string,
    matchId: string,
    cardIds: readonly string[],
    messageId?: string,
  ): Promise<ChatMessageDTO> {
    return this.enqueueExternal(async () => {
      this.touchActivity(clock(this.deps));
      const cacheKey = `claim:${playerId}:${commandId}`;
      const hash = createHash('sha256')
        .update(JSON.stringify({ matchId, cardIds, messageId: messageId ?? null }))
        .digest('hex');
      const cached = this.chatCommands.get(cacheKey);
      if (cached) {
        if (cached.hash === hash && cached.message?.kind === 'claim') {
          return cached.message;
        }
        throw new AppError('ERR_INVALID_ACTION', 'commandId повторён с другим payload');
      }

      const member = this.requireMember(playerId);
      if (!this.meta.chatEnabled) {
        throw new AppError('ERR_CHAT_DISABLED', 'Чат отключён хостом');
      }
      if (member.role !== 'operative' || !member.team) {
        throw new AppError('ERR_CLAIM_NOT_ALLOWED_ROLE', 'Клейм доступен только отгадывающим');
      }
      if (this.meta.status !== 'active' || !this.gameState) {
        throw new AppError('ERR_CLAIM_NOT_ALLOWED_ROLE', 'Клейм доступен только в активной партии');
      }
      if (!this.matchId || matchId !== this.matchId) {
        throw new AppError('ERR_CLAIM_MATCH_MISMATCH', 'Клейм относится к другой партии');
      }

      const view = this.deps.runtime.project(this.gameState, {
        playerId: member.playerId,
        nickname: member.nickname,
        role: member.role,
        team: member.team,
        isHost: member.playerId === this.meta.hostPlayerId,
      }) as {
        phase?: string;
        activeTeam?: string;
        turn?: number;
        cards?: Array<{ id: string; text: { raw: string }; revealed: boolean }>;
      };
      if (view.phase !== 'clue' && view.phase !== 'guess') {
        throw new AppError('ERR_CLAIM_WINDOW_CLOSED', 'Клейм доступен только в ходе партии');
      }

      if (cardIds.length === 0 || cardIds.length > 10 || new Set(cardIds).size !== cardIds.length) {
        throw new AppError('ERR_CLAIM_INVALID_CARD', 'Некорректный набор карт клейма');
      }
      const board = new Map((view.cards ?? []).map((card) => [card.id, card]));
      const items = cardIds.map((cardId) => {
        const card = board.get(cardId);
        if (!card) {
          throw new AppError('ERR_CLAIM_INVALID_CARD', 'Карта не найдена на доске');
        }
        if (card.revealed) {
          throw new AppError('ERR_CLAIM_CARD_ALREADY_REVEALED', 'Карта уже открыта');
        }
        return { cardId, word: card.text.raw };
      });

      const currentTurn = view.turn ?? 0;
      const history = await this.deps.chat.readChat(this.code);
      // Уникальность — на ход команды: один игрок, один новый клейм за turn.
      const existing = history.find((message) => (
        message.kind === 'claim'
        && message.senderId === playerId
        && message.matchId === matchId
        && message.turn === currentTurn
      ));

      if (messageId) {
        const target = history.find((message) => message.id === messageId);
        if (!target || target.kind !== 'claim'
          || target.senderId !== playerId
          || target.matchId !== matchId
          || target.turn !== currentTurn) {
          throw new AppError('ERR_CLAIM_EDIT_FORBIDDEN', 'Этот клейм нельзя редактировать');
        }
        // Редактировать можно строго до шифра капитана в своём ходе.
        if (view.phase !== 'clue' || view.activeTeam !== member.team) {
          throw new AppError('ERR_CLAIM_WINDOW_CLOSED', 'Редактирование клейма сейчас недоступно');
        }
        const updated: ChatMessageDTO = { ...target, items };
        const saved = await this.deps.chat.updateChat(this.code, updated);
        if (!saved) {
          throw new AppError('ERR_INTERNAL', 'Не удалось обновить клейм', 500);
        }
        this.deps.onChatMessage?.(this.code, updated);
        this.rememberChatCommand(cacheKey, hash, { message: updated });
        return updated;
      }

      if (existing) {
        throw new AppError('ERR_CLAIM_ALREADY_SENT', 'Вы уже отправили клейм в этом ходу');
      }
      // Новый клейм можно отправить только пока капитан своей команды ещё не дал шифр.
      if (view.phase !== 'clue' || view.activeTeam !== member.team) {
        throw new AppError('ERR_CLAIM_WINDOW_CLOSED', 'Отправка клейма сейчас недоступна');
      }

      const message: ChatMessageDTO = {
        kind: 'claim',
        id: randomUUID(),
        seq: await this.nextChatSeq(),
        ts: clock(this.deps),
        senderId: playerId,
        senderName: member.nickname,
        teamAtSend: member.team,
        gameId: 'cluekeys',
        matchId,
        turn: currentTurn,
        items,
      };
      await this.appendChat(message);
      this.rememberChatCommand(cacheKey, hash, { message });
      return message;
    });
  }

  async fullClearChat(playerId: string, commandId: string): Promise<ChatClearedEvent> {
    return this.enqueueExternal(async () => {
      this.touchActivity(clock(this.deps));
      const cacheKey = `fullclear:${playerId}:${commandId}`;
      const cached = this.chatCommands.get(cacheKey);
      if (cached?.cleared) {
        return cached.cleared;
      }

      this.requireHost(playerId);
      const host = this.requireMember(playerId);
      const now = clock(this.deps);
      const clearedBeforeSeq = await this.nextChatSeq();
      try {
        await this.deps.chat.clearChat(this.code);
      } catch {
        throw new AppError('ERR_INTERNAL', 'Не удалось очистить чат', 500);
      }
      const systemMessage: ChatMessageDTO = {
        kind: 'system',
        id: randomUUID(),
        seq: await this.nextChatSeq(),
        ts: now,
        senderId: null,
        senderName: host.nickname,
        teamAtSend: 'spectator',
        code: 'CHAT_CLEARED_BY_HOST',
      };
      await this.appendChat(systemMessage);
      const event: ChatClearedEvent = { clearedBeforeSeq, systemMessage };
      this.rememberChatCommand(cacheKey, commandId, { cleared: event });
      this.lobbyJournal = this.appendJournal(
        this.lobbyJournal,
        'CHAT_CLEARED_BY_HOST',
        { nickname: host.nickname },
        now,
      );
      await this.commit(
        this.buildSnapshot({
          meta: { ...this.meta, updatedAt: now },
          lobbyJournal: this.lobbyJournal,
          revision: this.revision + 1,
        }),
        'settings',
      );
      this.deps.onChatCleared?.(this.code, event);
      return event;
    });
  }

  private async nextChatSeq(): Promise<number> {
    if (this.chatSeq === 0) {
      const history = await this.deps.chat.readChat(this.code);
      this.chatSeq = history.reduce((max, message) => Math.max(max, message.seq), 0);
    }
    const seq = await this.deps.chat.nextChatSeq(this.code, this.chatSeq);
    this.chatSeq = seq;
    return seq;
  }

  private async appendChat(message: ChatMessageDTO): Promise<void> {
    try {
      await this.deps.chat.appendChat(this.code, message);
    } catch {
      throw new AppError('ERR_INTERNAL', 'Не удалось сохранить сообщение', 500);
    }
    this.deps.onChatMessage?.(this.code, message);
  }

  private rememberChatCommand(
    key: string,
    hash: string,
    value: { message?: ChatMessageDTO; cleared?: ChatClearedEvent },
  ): void {
    this.chatCommands.set(key, { hash, ...value });
    while (this.chatCommands.size > 200) {
      const oldest = this.chatCommands.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.chatCommands.delete(oldest);
    }
  }

  // ── Чтение ──────────────────────────────────────────────────────────────

  snapshotFor(playerId: string, reason: RoomStateReason = 'resync'): RoomStateMessage {
    return this.serializeRoomForPlayer(playerId, reason);
  }

  /** Контракт проекции: единственная точка сериализации состояния под viewer. */
  serializeRoomForPlayer(playerId: string, reason: RoomStateReason = 'resync'): RoomStateMessage {
    const member = this.members.get(playerId);
    if (!member) {
      throw new AppError('ERR_NOT_IN_ROOM', 'Участник не найден');
    }
    const connectedPlayerIds = this.connectedPlayerIds();
    const actor: GameActor = {
      playerId: member.playerId,
      nickname: member.nickname,
      role: member.role,
      team: member.team,
      isHost: member.playerId === this.meta.hostPlayerId,
      rolesLocked: this.meta.rolesLocked,
      connectedPlayerIds,
    };
    const view = this.gameState
      ? this.deps.runtime.project(this.gameState, actor)
      : null;
    const entitlements = entitlementsForProfile(member.profile);
    return {
      protocolVersion: 1,
      serverNow: clock(this.deps),
      revision: this.revision,
      reason,
      room: this.meta,
      policy: {
        mode: 'casual',
        allowGuests: true,
        allowMidGameJoin: true,
        allowPause: true,
        allowHostOverride: true,
        isolateSpectatorChat: false,
        hasPlus: entitlements.hasPlus,
        unlockedDecks: entitlements.unlockedDecks,
      },
      members: this.memberList,
      you: member,
      matchId: this.matchId,
      lobbyJournal: this.lobbyJournal,
      gameView: view,
    };
  }

  toSnapshot(): RoomSnapshot {
    return this.buildSnapshot({});
  }

  // ── Таймеры ─────────────────────────────────────────────────────────────

  schedule(): void {
    if (this.closed || this.meta.status !== 'active' || !this.gameState) {
      if (this.deadlineTimer) {
        clearTimeout(this.deadlineTimer);
        this.deadlineTimer = null;
      }
      this.deadlineAt = null;
      return;
    }
    const now = clock(this.deps);
    const wakeAt = this.deps.runtime.nextWakeAt(this.gameState, now);
    if (wakeAt === null) {
      if (this.deadlineTimer) {
        clearTimeout(this.deadlineTimer);
        this.deadlineTimer = null;
      }
      this.deadlineAt = null;
      return;
    }
    // Большинство команд не меняет ближайший дедлайн. Не пересоздаём
    // setTimeout без необходимости: иначе каждый ход даёт лишний churn.
    if (this.deadlineTimer && this.deadlineAt === wakeAt && wakeAt > now) {
      return;
    }
    if (this.deadlineTimer) {
      clearTimeout(this.deadlineTimer);
      this.deadlineTimer = null;
    }
    this.deadlineAt = wakeAt;
    const delay = Math.max(0, wakeAt - now);
    this.deadlineToken += 1;
    const token = this.deadlineToken;
    this.deadlineTimer = setTimeout(() => {
      void this.enqueue(async () => {
        if (this.deadlineToken !== token) {
          return;
        }
        await this.handleWake();
      });
    }, delay);
    this.deadlineTimer.unref?.();
  }

  async close(): Promise<void> {
    this.closed = true;
    this.deps.logger?.info(
      { roomKey: this.code, gameId: this.meta.gameId },
      'room unloaded from memory',
    );
    if (this.deadlineTimer) {
      clearTimeout(this.deadlineTimer);
      this.deadlineTimer = null;
    }
    this.deadlineAt = null;
    if (this.hostTransferTimer) {
      clearTimeout(this.hostTransferTimer);
      this.hostTransferTimer = null;
    }
    for (const timer of this.disconnectGraceTimers.values()) {
      clearTimeout(timer);
    }
    this.disconnectGraceTimers.clear();
    for (const timer of this.disconnectSlotReleaseTimers.values()) {
      clearTimeout(timer);
    }
    this.disconnectSlotReleaseTimers.clear();
    await this.persistQuietly();
  }

  // ── Приватные ───────────────────────────────────────────────────────────

  private async handleWake(): Promise<void> {
    this.deadlineTimer = null;
    this.deadlineAt = null;
    if (this.closed || this.meta.status !== 'active' || !this.gameState) {
      return;
    }
    const now = clock(this.deps);
    const next = this.deps.runtime.expire(this.gameState, this.gameContext(now));
    if (next === this.gameState) {
      this.schedule();
      return;
    }
    const finished = this.deps.runtime.isFinished(next);
    const snapshot = this.buildSnapshot({
      meta: {
        ...this.meta,
        status: finished ? 'finished' : 'active',
        ...(finished ? { rolesLocked: false } : {}),
        updatedAt: now,
      },
      gameState: next,
      revision: this.revision + 1,
    });
    await this.commit(snapshot, finished ? 'finish' : 'timeout');
    if (finished) {
      await this.persistMatchFinish(now);
      return;
    }
    await this.settleEmptyTeams(now);
  }

  private async settleEmptyTeams(now: number): Promise<void> {
    if (this.meta.status !== 'active' || !this.gameState) {
      return;
    }
    for (let guard = 0; guard < 8; guard += 1) {
      const team = this.deps.runtime.activeTeamOf(this.gameState);
      if (!team) {
        return;
      }
      const hasPlayers = this.memberList.some((member) => (
        member.team === team && member.role !== 'spectator' && member.connected
      ));
      if (hasPlayers) {
        return;
      }
      const next = this.deps.runtime.skipTurn(this.gameState, now);
      if (next === this.gameState) {
        return;
      }
      const finished = this.deps.runtime.isFinished(next);
      const snapshot = this.buildSnapshot({
        meta: {
          ...this.meta,
          status: finished ? 'finished' : 'active',
          ...(finished ? { rolesLocked: false } : {}),
          updatedAt: now,
        },
        gameState: next,
        revision: this.revision + 1,
      });
      await this.commit(snapshot, finished ? 'finish' : 'timeout');
      if (finished) {
        await this.persistMatchFinish(now);
        return;
      }
    }
  }

  private async resyncGame(now: number): Promise<void> {
    if (this.meta.status !== 'active' || !this.gameState) {
      return;
    }
    const next = this.deps.runtime.expire(this.gameState, this.gameContext(now));
    if (next !== this.gameState) {
      const finished = this.deps.runtime.isFinished(next);
      const snapshot = this.buildSnapshot({
        meta: {
          ...this.meta,
          status: finished ? 'finished' : 'active',
          ...(finished ? { rolesLocked: false } : {}),
          updatedAt: now,
        },
        gameState: next,
        revision: this.revision + 1,
      });
      await this.commit(snapshot, finished ? 'finish' : 'presence');
      if (finished) {
        await this.persistMatchFinish(now);
        return;
      }
    }
    await this.settleEmptyTeams(now);
  }

  private scheduleDisconnectGrace(playerId: string): void {
    this.cancelDisconnectGrace(playerId);
    const timer = setTimeout(() => {
      void this.enqueue(async () => {
        this.disconnectGraceTimers.delete(playerId);
        if (!this.disconnectingPlayerIds.has(playerId)) {
          return;
        }
        this.disconnectingPlayerIds.delete(playerId);
        if (this.meta.status === 'active' && this.gameState) {
          const now = clock(this.deps);
          const next = this.deps.runtime.expire(this.gameState, this.gameContext(now));
          if (next !== this.gameState) {
            const finished = this.deps.runtime.isFinished(next);
            const snapshot = this.buildSnapshot({
              meta: {
                ...this.meta,
                status: finished ? 'finished' : 'active',
                ...(finished ? { rolesLocked: false } : {}),
                updatedAt: now,
              },
              gameState: next,
              revision: this.revision + 1,
            });
            await this.commit(snapshot, finished ? 'finish' : 'presence');
            if (finished) {
              await this.persistMatchFinish(now);
            } else {
              await this.settleEmptyTeams(now);
            }
          }
        }
      });
    }, DISCONNECT_GRACE_MS);
    this.disconnectGraceTimers.set(playerId, timer);
    timer.unref?.();
  }

  private cancelDisconnectGrace(playerId: string): void {
    const timer = this.disconnectGraceTimers.get(playerId);
    if (timer) {
      clearTimeout(timer);
      this.disconnectGraceTimers.delete(playerId);
    }
  }

  private scheduleSlotRelease(_playerId: string): void {
    // По правилам codenames.md вылетевший игрок сохраняет команду и роль при возвращении;
    // автопередача прав хоста выполняется отдельно через scheduleHostTransfer (60 с).
  }

  private cancelSlotRelease(playerId: string): void {
    const timer = this.disconnectSlotReleaseTimers.get(playerId);
    if (timer) {
      clearTimeout(timer);
      this.disconnectSlotReleaseTimers.delete(playerId);
    }
  }

  private scheduleHostTransfer(): void {
    if (this.hostTransferTimer) {
      clearTimeout(this.hostTransferTimer);
      this.hostTransferTimer = null;
    }
    const host = this.members.get(this.meta.hostPlayerId);
    if (!host || host.connected) {
      return;
    }
    this.hostTransferTimer = setTimeout(() => {
      void this.enqueue(async () => {
        const currentHost = this.members.get(this.meta.hostPlayerId);
        if (!currentHost || currentHost.connected) {
          this.scheduleHostTransfer();
          return;
        }
        const candidates = this.memberList.filter(
          (member) => member.connected && member.playerId !== this.meta.hostPlayerId,
        );
        const next = candidates.find((member) => Boolean(member.profile)) ?? candidates[0];
        if (!next) {
          this.scheduleHostTransfer();
          return;
        }
        await this.transferHostTo(next.playerId, 'HOST_AUTO_TRANSFERRED');
      });
    }, HOST_TRANSFER_MS);
    this.hostTransferTimer.unref?.();
  }

  private async transferHostToNextConnected(): Promise<void> {
    const candidates = this.memberList.filter(
      (member) => member.connected && member.playerId !== this.meta.hostPlayerId,
    );
    const next = candidates.find((member) => Boolean(member.profile)) ?? candidates[0];
    if (!next) {
      this.scheduleHostTransfer();
      return;
    }
    await this.transferHostTo(next.playerId, 'HOST_AUTO_TRANSFERRED');
  }

  private async transferHostTo(targetId: string, code: 'HOST_TRANSFERRED' | 'HOST_AUTO_TRANSFERRED'): Promise<RoomStateMessage> {
    const target = this.members.get(targetId);
    if (!target) {
      throw new AppError('ERR_NOT_IN_ROOM', 'Участник не найден');
    }
    const now = clock(this.deps);
    const members = this.memberList.map((member) => ({ ...member, isHost: member.playerId === targetId }));
    const lobbyJournal = this.appendJournal(this.lobbyJournal, code, { nickname: target.nickname }, now);
    const snapshot = this.buildSnapshot({
      meta: { ...this.meta, hostPlayerId: targetId, updatedAt: now },
      members,
      lobbyJournal,
      revision: this.revision + 1,
    });
    await this.commit(snapshot, 'settings');
    return this.snapshotFor(targetId, 'settings');
  }

  private async setRole(targetId: string, role: PlayerRole): Promise<RoomStateMessage> {
    const current = this.members.get(targetId);
    const team = role === 'spectator' ? null : (current?.team ?? 'red');
    const seat = resolveSeat(this.memberList, targetId, role, team);
    const members = this.memberList.map((member) => (
      member.playerId === targetId ? { ...member, role: seat.role, team: seat.team } : member
    ));
    const snapshot = this.buildSnapshot({ members, revision: this.revision + 1 });
    await this.commit(snapshot, 'seat');
    await this.resyncGame(clock(this.deps));
    return this.snapshotFor(targetId, 'seat');
  }

  private async setTeam(targetId: string, team: Team): Promise<RoomStateMessage> {
    const target = this.members.get(targetId);
    if (!target) {
      throw new AppError('ERR_NOT_IN_ROOM', 'Участник не найден');
    }
    const members = this.memberList.map((member) => {
      if (member.playerId !== targetId) {
        return member;
      }
      const changesTeam = member.team !== team;
      return {
        ...member,
        team,
        role: member.role === 'spectator'
          ? 'operative'
          : member.role === 'captain' && changesTeam
            ? 'operative'
            : member.role,
      };
    });
    const snapshot = this.buildSnapshot({ members, revision: this.revision + 1 });
    await this.commit(snapshot, 'seat');
    await this.resyncGame(clock(this.deps));
    return this.snapshotFor(targetId, 'seat');
  }

  private async freeCaptain(team: Team): Promise<RoomStateMessage> {
    const captain = this.memberList.find((entry) => entry.team === team && entry.role === 'captain');
    if (!captain) {
      throw new AppError('ERR_CAPTAIN_SLOT_TAKEN', 'Слот капитана уже свободен');
    }
    const members = this.memberList.map((member) => (
      member.playerId === captain.playerId ? { ...member, role: 'operative' as const } : member
    ));
    const snapshot = this.buildSnapshot({ members, revision: this.revision + 1 });
    await this.commit(snapshot, 'seat');
    await this.resyncGame(clock(this.deps));
    return this.snapshotFor(captain.playerId, 'seat');
  }

  private shuffleTeams(members: RoomMemberDTO[]): RoomMemberDTO[] {
    const active = members.filter((member) => member.role !== 'spectator');
    const spectators = members.filter((member) => member.role === 'spectator');
    const shuffled = [...active];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const swap = randomInt(0, index + 1);
      const current = shuffled[index];
      const other = shuffled[swap];
      if (current && other) {
        shuffled[index] = other;
        shuffled[swap] = current;
      }
    }
    const redCount = Math.ceil(shuffled.length / 2);
    return [
      ...shuffled.map((member, index): RoomMemberDTO => ({
        ...member,
        team: index < redCount ? 'red' : 'blue',
        role: index === 0 || index === redCount ? 'captain' : 'operative',
      })),
      ...spectators,
    ];
  }

  private startNewGameState(
    now: number,
    mode: RoomMetaDTO['mode'],
    timerConfig: TimerConfigDTO,
    withReshuffleCue = false,
    boardLayout = this.meta.boardLayout ?? DEFAULT_BOARD_LAYOUT,
  ) {
    const seed = randomInt(1, 2_147_483_647);
    const matchId = randomUUID();
    const previous = this.gameState as {
      recentNorms?: string[];
      usedNorms?: string[];
      nextIds?: { cue?: number };
    } | null;
    const state = this.deps.runtime.create({
      seed,
      now,
      mode,
      packSlugs: this.meta.packSlugs,
      recentNorms: previous?.recentNorms ?? [],
      usedNorms: previous?.usedNorms ?? [],
      timerConfig,
      boardLayout,
      initialCue: withReshuffleCue ? 'game_reshuffled' : null,
      minCueSeq: previous?.nextIds?.cue ?? 1,
    });
    return { seed, matchId, state };
  }

  private reshuffleWordsState(state: unknown, now: number) {
    const seed = randomInt(1, 2_147_483_647);
    const nextState = this.deps.runtime.reshuffle(state, { seed, now });
    return { seed, state: nextState };
  }

  private beginMatch(seed: number, mode: RoomMetaDTO['mode'], timerConfig: TimerConfigDTO, now: number): void {
    this.startedAt = now;
    this.initialSnapshot = {
      seed,
      mode,
      packSlugs: this.meta.packSlugs,
      timerConfig,
    };
    this.actions = [];
  }

  private gameContext(now: number): GameStepContext {
    return {
      now,
      activeOperativeIds: this.activeOperativeIds(),
      connectedPlayerIds: this.connectedPlayerIds(),
    };
  }

  private connectedPlayerIds(): string[] {
    return this.memberList
      .filter((member) => member.connected || this.disconnectingPlayerIds.has(member.playerId))
      .map((member) => member.playerId);
  }

  private activeOperativeIds(): string[] {
    if (!this.gameState) {
      return [];
    }
    const team = this.deps.runtime.activeTeamOf(this.gameState);
    if (!team) {
      return [];
    }
    return this.memberList
      .filter((member) => (
        member.team === team
        && member.role === 'operative'
        && (member.connected || this.disconnectingPlayerIds.has(member.playerId))
      ))
      .map((member) => member.playerId);
  }

  private requireMember(playerId: string): RoomMemberDTO {
    const member = this.members.get(playerId);
    if (!member) {
      throw new AppError('ERR_NOT_IN_ROOM', 'Сначала войдите в комнату');
    }
    return member;
  }

  private requireHost(playerId: string): void {
    const member = this.requireMember(playerId);
    if (!isHost(member, this.meta.hostPlayerId)) {
      throw new AppError('ERR_HOST_ONLY', 'Это действие доступно только хосту');
    }
  }

  /** Реальное действие игрока — обновляем метку активности (не пинги/реконнекты). */
  private touchActivity(now: number): void {
    this.lastActivityAt = now;
  }

  private appendJournal(
    journal: LobbyJournalEntryDTO[],
    code: LobbyJournalEntryDTO['code'],
    params: LobbyJournalEntryDTO['params'],
    ts: number,
  ): LobbyJournalEntryDTO[] {
    const nextId = (journal[0]?.id ?? 0) + 1;
    return [{ id: nextId, ts, code, params }, ...journal].slice(0, 100);
  }

  private trimCommandCache(cache: Map<string, { hash: string; revision: number }>): void {
    while (cache.size > COMMAND_CACHE_LIMIT) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      cache.delete(oldest);
    }
  }

  private buildSnapshot(overrides: Partial<RoomSnapshot>): RoomSnapshot {
    return {
      version: 1,
      meta: this.meta,
      members: this.memberList,
      bannedIds: [...this.bannedIds],
      bannedUserIds: [...this.bannedUserIds],
      bannedSessionHashes: [...this.bannedSessionHashes],
      bannedUserIdsByPlayer: Object.fromEntries(this.bannedUserIdsByPlayer),
      bannedSessionHashesByPlayer: Object.fromEntries(this.bannedSessionHashesByPlayer),
      lobbyJournal: this.lobbyJournal,
      matchId: this.matchId,
      seed: this.seed,
      gameState: this.gameState,
      startedAt: this.startedAt,
      initialSnapshot: this.initialSnapshot,
      revision: this.revision,
      persistedMatchFinished: this.persistedMatchFinished,
      commandCache: Object.fromEntries(this.commandCache),
      chatSeq: this.chatSeq,
      ipBans: Object.fromEntries(this.ipBans),
      memberIpHashes: Object.fromEntries(this.memberIpHashes),
      memberUserIds: Object.fromEntries(this.memberUserIds),
      memberSessionHashes: Object.fromEntries(this.memberSessionHashes),
      lastActivityAt: this.lastActivityAt,
      creatorKey: this._creatorKey,
      ...overrides,
    };
  }

  private hydrate(snapshot: RoomSnapshot): void {
    const legacyMeta = snapshot.meta as Partial<RoomMetaDTO> & typeof snapshot.meta;
    this.meta = {
      ...snapshot.meta,
      gameId: snapshot.meta.gameId === 'codenames' ? this.deps.runtime.id : snapshot.meta.gameId,
      kind: snapshot.meta.kind ?? 'ephemeral',
      pinPriority: snapshot.meta.pinPriority ?? 0,
      packSlugs: legacyMeta.packSlugs ?? [...DEFAULT_ROOM_SETTINGS.packSlugs],
      boardLayout: legacyMeta.boardLayout ?? { ...DEFAULT_BOARD_LAYOUT },
      ruleTags: normalizeRuleTags(legacyMeta.ruleTags ?? []),
    };
    this.members = new Map(snapshot.members.map((member) => [member.playerId, member]));
    this.bannedIds = new Set(snapshot.bannedIds);
    this.bannedUserIds = new Set(snapshot.bannedUserIds ?? []);
    this.bannedSessionHashes = new Set(snapshot.bannedSessionHashes ?? []);
    this.bannedUserIdsByPlayer = new Map(Object.entries(snapshot.bannedUserIdsByPlayer ?? {}));
    this.bannedSessionHashesByPlayer = new Map(Object.entries(snapshot.bannedSessionHashesByPlayer ?? {}));
    this.lobbyJournal = snapshot.lobbyJournal ?? [];
    this.matchId = snapshot.matchId;
    this.seed = snapshot.seed;
    this.gameState = snapshot.gameState;
    this.startedAt = snapshot.startedAt ?? 0;
    this.initialSnapshot = snapshot.initialSnapshot ?? null;
    this.revision = snapshot.revision;
    this.persistedMatchFinished = snapshot.persistedMatchFinished ?? false;
    this.commandCache = new Map(Object.entries(snapshot.commandCache ?? {}));
    this.chatSeq = snapshot.chatSeq ?? 0;
    this.ipBans = new Map(Object.entries(snapshot.ipBans ?? {}));
    this.memberIpHashes = new Map(Object.entries(snapshot.memberIpHashes ?? {}));
    this.memberUserIds = new Map(Object.entries(snapshot.memberUserIds ?? {}));
    this.memberSessionHashes = new Map(Object.entries(snapshot.memberSessionHashes ?? {}));
    this.lastActivityAt = snapshot.lastActivityAt ?? this.meta.updatedAt;
    this._creatorKey = snapshot.creatorKey ?? '';
  }

  private async commit(snapshot: RoomSnapshot, reason: RoomStateReason): Promise<void> {
    let saved: boolean;
    try {
      saved = await this.deps.snapshots.save(snapshot, snapshot.revision);
    } catch (error) {
      throw new AppError('ERR_INTERNAL', 'Не удалось сохранить состояние комнаты', 500);
    }
    if (!saved) {
      const fresh = await this.deps.snapshots.get(this.code);
      if (fresh) {
        this.hydrate(fresh);
      }
      throw new AppError('ERR_INTERNAL', 'Конфликт версии комнаты', 500);
    }
    this.hydrate(snapshot);
    this.deps.logger?.debug(
      { roomKey: this.code, gameId: this.meta.gameId, revision: snapshot.revision, reason },
      'room committed',
    );
    this.deps.broadcast(this.code, reason);
    this.schedule();
  }

  private async persistQuietly(): Promise<void> {
    try {
      await this.deps.snapshots.save(this.toSnapshot(), this.revision);
    } catch {
      // best-effort
    }
  }

  private async persistMatchFinish(now: number): Promise<void> {
    if (!this.matchId || this.persistedMatchFinished) {
      return;
    }
    this.persistedMatchFinished = true;
    const activePlayers = this.memberList.filter((member) => member.role !== 'spectator').length;
    if (activePlayers < 4) {
      await this.deps.actions.clearActions(this.code).catch(() => undefined);
      return;
    }
    const result = this.deps.runtime.result(this.gameState);
    // После рестарта массив в памяти пуст: replay-лог восстанавливаем из Redis.
    const actions = this.actions.length > 0
      ? this.actions
      : await this.deps.actions.readActions(this.code).catch(() => []);
    // Старые снапшоты не содержали стартовую конфигурацию — собираем минимальную,
    // достаточную для воспроизведения движком.
    const initialSnapshot = this.initialSnapshot ?? {
      seed: this.seed,
      mode: this.meta.mode,
      timerConfig: this.meta.timerConfig,
    };
    const input: MatchFinishInput = {
      matchId: this.matchId,
      roomCode: this.code,
      gameId: this.meta.gameId,
      mode: this.meta.mode,
      seed: this.seed,
      engineVersion: this.deps.runtime.engineVersion,
      winner: result?.winner ?? null,
      reason: result?.reason ?? null,
      participants: this.memberList.map((member) => ({
        playerId: member.playerId,
        nickname: member.nickname,
        role: member.role,
        team: member.team,
        userId: member.profile?.id ?? null,
        avatarUrl: member.profile?.avatarUrl ?? member.avatarUrl ?? null,
      })),
      facts: this.deps.runtime.facts(this.gameState),
      initialSnapshot,
      actions,
      startedAt: this.startedAt || this.meta.createdAt,
      finishedAt: now,
    };
    try {
      await this.deps.matches.persistMatchFinish(input);
      await this.deps.actions.clearActions(this.code);
    } catch (error) {
      try {
        await this.deps.outbox.outboxSet(this.matchId, input);
      } catch {
        // outbox тоже недоступен — данные в Redis-снапшоте комнаты, но итог может быть потерян
      }
    }
  }

  private async clearClaims(): Promise<void> {
    this.chatCommands.clear();
    try {
      const ids = await this.deps.chat.removeClaims(this.code);
      if (ids.length > 0) {
        this.deps.onClaimsRemoved?.(this.code, ids);
      }
    } catch {
      // не блокируем старт новой партии из-за очистки чата
    }
  }

  private async appendAction(action: unknown): Promise<void> {
    this.actions.push(action);
    if (this.actions.length > ACTIONS_LIMIT) {
      this.actions.splice(0, this.actions.length - ACTIONS_LIMIT);
    }
    try {
      await this.deps.actions.appendAction(this.code, action);
    } catch {
      // best-effort replay log: в памяти действие остаётся
    }
  }

  private async clearActions(): Promise<void> {
    try {
      await this.deps.actions.clearActions(this.code);
    } catch {
      // best-effort
    }
  }

  /** Внутренняя очередь: таймеры, grace-дисконнект и передача хоста. */
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    return this.enqueueUnchecked(operation);
  }

  /**
   * Внешняя команда: защищена пределом очереди, чтобы флуд не растил память.
   * Сверх лимита клиент сразу получает ERR_RATE_LIMITED.
   */
  private enqueueExternal<T>(operation: () => Promise<T>): Promise<T> {
    const limit = this.deps.commandQueueLimit ?? 64;
    if (this.pendingOperations >= limit) {
      return Promise.reject(new AppError(
        'ERR_RATE_LIMITED',
        'Слишком много команд за короткое время',
        429,
      ));
    }
    return this.enqueueUnchecked(operation);
  }

  private enqueueUnchecked<T>(operation: () => Promise<T>): Promise<T> {
    this.pendingOperations += 1;
    const run = async (): Promise<T> => {
      try {
        return await operation();
      } finally {
        this.pendingOperations -= 1;
      }
    };
    const result = this.queue.then(run, run);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private recordIpBan(playerId: string, now: number): void {
    const cooldown = this.deps.banIpCooldownMs ?? 0;
    const ipHash = this.memberIpHashes.get(playerId);
    if (!ipHash || cooldown <= 0) {
      return;
    }
    // Не запираем сеть самого хоста: иначе бан гостя из той же квартиры/NAT
    // заблокировал бы возврат хоста после переподключения.
    const hostIpHash = this.memberIpHashes.get(this.meta.hostPlayerId);
    if (ipHash === hostIpHash) {
      return;
    }
    this.ipBans.set(ipHash, now + cooldown);
  }

  private releaseIpBan(playerId: string): void {
    const ipHash = this.memberIpHashes.get(playerId);
    if (!ipHash) {
      return;
    }
    const stillBanned = [...this.bannedIds].some(
      (id) => id !== playerId && this.memberIpHashes.get(id) === ipHash,
    );
    if (!stillBanned) {
      this.ipBans.delete(ipHash);
    }
  }

  private pruneIpBans(now: number): void {
    for (const [ipHash, until] of this.ipBans) {
      if (until <= now) {
        this.ipBans.delete(ipHash);
      }
    }
  }
}
