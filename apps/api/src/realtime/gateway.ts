import { z } from 'zod';

import {
  ChatFullClearPayloadSchema,
  ChatRollPayloadSchema,
  ChatSendClaimPayloadSchema,
  ChatSendSchema,
  CHAT_MAX_LENGTH,
  CommandEnvelopeSchema,
  GameActionSchema,
  HostActionSchema,
  InviteToRoomSchema,
  MemberUpdateSchema,
  normalizeUserText,
  normalizeRoomKey,
  RoomCodeSchema,
  SeatChangeSchema,
  TimePingSchema,
  UpdateSettingsSchema,
} from '@tabletop/shared';
import type {
  CommandAck,
  CommandEnvelope,
  ErrorCode,
  GameAction,
  HostAction,
  MemberUpdate,
  Result,
  SeatChange,
  TimePong,
  UpdateSettings,
} from '@tabletop/shared';

import type { AppConfig } from '../config';
import { sessionAvatarUrl } from '../auth/avatar';
import type { SessionStore, StoredSession } from '../auth/session';
import { hashSessionToken, readCookie } from '../auth/session';
import { AppError, errorCodeOf, isAppError } from '../errors';
import type { GameServer, GameSocket, RoomService } from '../rooms/room-service';
import type { PresenceService } from '../social/presence';
import type { UserStore } from '../users/types';
import { hashIp, resolveClientIp } from '../security/network';
import { isOriginAllowed } from '../security/origin';
import { SlidingWindowLimiter } from '../security/rate-limit';
import { serverMetrics } from '../observability';

const JoinInputSchema = z.strictObject({
  code: RoomCodeSchema,
  displayName: z.string().max(40).optional(),
  lastRevision: z.number().int().nonnegative().optional(),
  password: z.string().max(64).optional(),
});

interface GatewayDeps {
  io: GameServer;
  service: RoomService;
  sessions: SessionStore;
  users?: UserStore;
  config: AppConfig;
  presence?: PresenceService;
}

function fail(error: unknown): { ok: false; code: ErrorCode; message?: string } {
  if (error instanceof z.ZodError) {
    serverMetrics.recordValidationError();
  }
  const code = error instanceof z.ZodError
    ? 'ERR_INVALID_PAYLOAD'
    : errorCodeOf(error) as ErrorCode;
  return {
    ok: false,
    code,
    ...(isAppError(error) ? { message: error.message } : {}),
  };
}

function commandIdOf(raw: unknown): string {
  if (raw && typeof raw === 'object' && 'commandId' in raw && typeof raw.commandId === 'string') {
    return raw.commandId;
  }
  return '';
}

function parseEnvelope<T>(schema: z.ZodType<T>, raw: unknown): CommandEnvelope<T> {
  return CommandEnvelopeSchema(schema).parse(raw) as unknown as CommandEnvelope<T>;
}

/**
 * Убирает клиентское поле `filedByLabel` из `file_dispute` до строгой Zod-валидации:
 * сервер всегда формирует `filedByLabel` авторитетно из профиля участника.
 */
function sanitizeGameActionEnvelope(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return raw;
  }
  const envelope = raw as Record<string, unknown>;
  const payload = envelope.payload;
  if (
    payload
    && typeof payload === 'object'
    && !Array.isArray(payload)
    && (payload as Record<string, unknown>).type === 'file_dispute'
    && 'filedByLabel' in payload
  ) {
    const { filedByLabel: _ignored, ...rest } = payload as Record<string, unknown>;
    return { ...envelope, payload: rest };
  }
  return raw;
}

function rejected(commandId: string, error: unknown): CommandAck {
  if (error instanceof z.ZodError) {
    serverMetrics.recordValidationError();
  }
  const errorCode = error instanceof z.ZodError
    ? 'ERR_INVALID_PAYLOAD'
    : (errorCodeOf(error) as ErrorCode);
  return {
    commandId,
    status: 'rejected',
    errorCode,
    serverNow: Date.now(),
  };
}

function rateLimited(commandId = ''): CommandAck {
  return rejected(commandId, new AppError('ERR_RATE_LIMITED', 'Слишком много команд', 429));
}

function safeAck<T>(ack: unknown, payload: T): void {
  if (typeof ack === 'function') {
    (ack as (value: T) => void)(payload);
  }
}

export function setupRealtimeGateway({ io, service, sessions, users, config, presence }: GatewayDeps): void {
  const socketsByIp = new Map<string, Set<string>>();
  const events = new SlidingWindowLimiter();
  const actions = new SlidingWindowLimiter();
  const joins = new SlidingWindowLimiter();
  const chats = new SlidingWindowLimiter();
  const timePings = new SlidingWindowLimiter();
  const limits = config.security.limits;

  const bearerToken = (socket: GameSocket): string | null => {
    if (config.nodeEnv === 'production') {
      return null;
    }
    const authToken = typeof socket.handshake.auth?.token === 'string'
      ? socket.handshake.auth.token
      : null;
    if (authToken) return authToken;
    const header = socket.handshake.headers.authorization;
    if (!header) return null;
    const [scheme, value] = header.split(' ');
    return scheme?.toLowerCase() === 'bearer' && value ? value : null;
  };

  io.use((socket, next) => {
    void (async () => {
      // CSRF/Origin для WebSocket: cross-site handshake не должен получить cookie.
      if (!isOriginAllowed(
        socket.handshake.headers.origin,
        socket.handshake.headers.host,
        config.security.allowedOrigins,
      )) {
        next(new Error('ORIGIN_REJECTED'));
        return;
      }

      const ip = resolveClientIp(
        socket.handshake.address,
        socket.handshake.headers['x-forwarded-for'],
        config.security.trustProxy,
      );
      const ipHash = hashIp(ip, config.security.ipHashSecret);
      if (ipHash) {
        const active = socketsByIp.get(ipHash)?.size ?? 0;
        if (active >= limits.socketsPerIp) {
          next(new Error('RATE_LIMITED'));
          return;
        }
      }

      const token = readCookie(socket.handshake.headers.cookie, config.sessionCookie)
        ?? bearerToken(socket as GameSocket);
      if (!token) {
        next(new Error('AUTH_REQUIRED'));
        return;
      }
      const session = await sessions.get(token);
      if (!session) {
        next(new Error('AUTH_REQUIRED'));
        return;
      }
      if (session.userId && users) {
        const user = await users.getById(session.userId);
        if (user?.isBanned) {
          next(new Error('ERR_USER_BANNED'));
          return;
        }
      }
      (socket as GameSocket).data.session = session;
      (socket as GameSocket).data.sessionHash = hashSessionToken(token, config.sessionSecret);
      if (ipHash) {
        (socket as GameSocket).data.ipHash = ipHash;
      }
      next();
    })().catch(() => next(new Error('AUTH_REQUIRED')));
  });

  io.on('connection', (socketRaw) => {
    const socket = socketRaw as GameSocket;
    const session: StoredSession = socket.data.session;
    const playerId = session.playerId;
    const ipHash = socket.data.ipHash;
    const sessionHash = socket.data.sessionHash;

    if (session.userId) {
      void presence?.register(session.userId, socket.id).catch(() => undefined);
    }

    if (ipHash) {
      let set = socketsByIp.get(ipHash);
      if (!set) {
        set = new Set();
        socketsByIp.set(ipHash, set);
      }
      set.add(socket.id);
    }

    const consume = (limiter: SlidingWindowLimiter, key: string, limit: number, windowMs: number) => (
      limiter.consume(key, limit, windowMs).allowed
    );

    /** Все команды должны относиться к комнате, к которой реально привязан сокет. */
    const boundRoom = (roomCode: string): string => {
      const current = socket.data.roomCode;
      if (!current) {
        throw new AppError('ERR_NOT_IN_ROOM', 'Сначала войдите в комнату');
      }
      if (current !== normalizeRoomKey(roomCode)) {
        throw new AppError('ERR_NOT_IN_ROOM', 'Команда относится к другой комнате');
      }
      return current;
    };

    const eventAllowed = (): boolean => (
      consume(events, `socket:${socket.id}`, limits.eventsPer10Seconds, 10_000)
    );

    socket.on('room:join', (payload, ack) => {
      void (async () => {
        try {
          if (!eventAllowed()) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком много запросов', 429)));
            return;
          }
          if (!consume(joins, `join:${socket.id}`, limits.joinPerMinute, 60_000)
            || (ipHash && !consume(joins, `join-ip:${ipHash}`, limits.joinPerIpPerMinute, 60_000))) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком много попыток входа', 429)));
            return;
          }
          const input = JoinInputSchema.parse((payload ?? {}) as unknown);
          const profile = session.userId ? await service.profileForUser(session.userId) : null;
          const fallbackName = profile?.displayName ?? session.nickname;
          const nickname = input.displayName
            ? normalizeUserText(input.displayName, 25) || fallbackName
            : fallbackName;
          const avatarUrl = profile ? null : sessionAvatarUrl(session, config.sessionSecret);
          const { state, chat } = await service.join(
            input.code,
            playerId,
            nickname,
            socket,
            ipHash,
            profile,
            avatarUrl,
            sessionHash,
          );
          if (session.userId) {
            const visibleCode = state.room.privacy === 'public' ? state.room.code : null;
            await presence?.setRoom(session.userId, socket.id, visibleCode).catch(() => undefined);
          }
          for (const message of chat) {
            socket.emit('chat:message', message as never);
          }
          safeAck(ack, { ok: true, data: state });
        } catch (error) {
          safeAck(ack, fail(error));
        }
      })();
    });

    socket.on('room:leave', (ack) => {
      void (async () => {
        try {
          if (!eventAllowed()) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком много запросов', 429)));
            return;
          }
          if (socket.data.roomCode) {
            await service.disconnect(socket);
            if (session.userId) {
              await presence?.setRoom(session.userId, socket.id, null).catch(() => undefined);
            }
            delete socket.data.roomCode;
          }
          safeAck(ack, { ok: true });
        } catch (error) {
          safeAck(ack, fail(error));
        }
      })();
    });

    const onCommand = <TPayload>(
      schema: z.ZodType<TPayload>,
      handler: (roomCode: string, payload: TPayload, commandId: string) => Promise<void>,
    ) => (raw: unknown, ack: unknown) => {
      void (async () => {
        const commandId = commandIdOf(raw);
        try {
          if (!eventAllowed()) {
            safeAck(ack, rateLimited(commandId));
            return;
          }
          if (!consume(actions, `actions:${playerId}`, limits.actionsPer10Seconds, 10_000)) {
            safeAck(ack, rateLimited(commandId));
            return;
          }
          const envelope = parseEnvelope(schema, raw);
          const roomCode = boundRoom(envelope.roomCode);
          await handler(roomCode, envelope.payload, envelope.commandId);
          safeAck(ack, {
            commandId: envelope.commandId,
            status: 'accepted',
            serverNow: Date.now(),
          });
        } catch (error) {
          safeAck(ack, rejected(commandId, error));
        }
      })();
    };

    socket.on('game:action', (raw, ack) => {
      void (async () => {
        const commandId = commandIdOf(raw);
        try {
          if (!eventAllowed()) {
            safeAck(ack, rateLimited(commandId));
            return;
          }
          if (!consume(actions, `actions:${playerId}`, limits.actionsPer10Seconds, 10_000)) {
            safeAck(ack, rateLimited(commandId));
            return;
          }
          const sanitizedRaw = sanitizeGameActionEnvelope(raw);
          const envelope = parseEnvelope(GameActionSchema, sanitizedRaw);
          const roomCode = boundRoom(envelope.roomCode);
          const result = await service.act(
            roomCode,
            playerId,
            envelope.matchId ?? '',
            envelope.commandId,
            envelope.payload,
          );
          safeAck(ack, {
            commandId: envelope.commandId,
            status: result.status,
            revision: result.revision,
            serverNow: Date.now(),
          });
        } catch (error) {
          safeAck(ack, rejected(commandId, error));
        }
      })();
    });

    socket.on('room:seat_change', onCommand(SeatChangeSchema, async (roomCode, payload) => {
      await service.seat(roomCode, playerId, payload as SeatChange);
    }));

    socket.on('room:member_update', onCommand(MemberUpdateSchema, async (roomCode, payload) => {
      await service.updateMember(roomCode, playerId, payload as MemberUpdate);
    }));

    socket.on('room:update_settings', onCommand(UpdateSettingsSchema, async (roomCode, payload) => {
      await service.updateSettings(roomCode, playerId, payload as UpdateSettings);
    }));

    socket.on('room:host_action', onCommand(HostActionSchema, async (roomCode, payload) => {
      await service.hostAction(roomCode, playerId, payload as HostAction);
    }));

    socket.on('room:extend_idle', (ack) => {
      void (async () => {
        try {
          if (!eventAllowed()) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком много запросов', 429)));
            return;
          }
          const roomCode = socket.data.roomCode;
          if (!roomCode) {
            throw new AppError('ERR_NOT_IN_ROOM', 'Сначала войдите в комнату');
          }
          await service.extendIdle(roomCode, playerId);
          safeAck(ack, { ok: true });
        } catch (error) {
          safeAck(ack, fail(error));
        }
      })();
    });

    socket.on('chat:send', (payload, ack) => {
      void (async () => {
        try {
          if (!eventAllowed()) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком много запросов', 429)));
            return;
          }
          if (!consume(chats, `chat:${playerId}`, limits.chatPerMinute, 60_000)) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком часто пишете в чат', 429)));
            return;
          }
          const input = ChatSendSchema.parse((payload ?? {}) as unknown);
          const text = normalizeUserText(input.text, CHAT_MAX_LENGTH);
          if (!text) {
            throw new AppError('ERR_INVALID_PAYLOAD', 'Пустое сообщение');
          }
          const roomCode = socket.data.roomCode;
          if (!roomCode) {
            throw new AppError('ERR_NOT_IN_ROOM', 'Сначала войдите в комнату');
          }
          await service.sendChat(roomCode, playerId, text);
          safeAck(ack, { ok: true });
        } catch (error) {
          safeAck(ack, fail(error));
        }
      })();
    });

    socket.on('chat:claim', (payload, ack) => {
      void (async () => {
        try {
          if (!eventAllowed()) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком много запросов', 429)));
            return;
          }
          if (!consume(chats, `chat:${playerId}`, limits.chatPerMinute, 60_000)) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком часто пишете в чат', 429)));
            return;
          }
          const input = ChatSendClaimPayloadSchema.parse((payload ?? {}) as unknown);
          const roomCode = socket.data.roomCode;
          if (!roomCode) {
            throw new AppError('ERR_NOT_IN_ROOM', 'Сначала войдите в комнату');
          }
          const message = input.messageId
            ? await service.sendClaim(
              roomCode,
              playerId,
              input.commandId,
              input.matchId,
              input.cardIds,
              input.messageId,
            )
            : await service.sendClaim(
              roomCode,
              playerId,
              input.commandId,
              input.matchId,
              input.cardIds,
            );
          safeAck(ack, { ok: true, data: message });
        } catch (error) {
          safeAck(ack, fail(error));
        }
      })();
    });

    socket.on('chat:fullclear', (payload, ack) => {
      void (async () => {
        try {
          if (!eventAllowed()) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком много запросов', 429)));
            return;
          }
          const input = ChatFullClearPayloadSchema.parse((payload ?? {}) as unknown);
          const roomCode = socket.data.roomCode;
          if (!roomCode) {
            throw new AppError('ERR_NOT_IN_ROOM', 'Сначала войдите в комнату');
          }
          const event = await service.fullClearChat(roomCode, playerId, input.commandId);
          safeAck(ack, { ok: true, data: event });
        } catch (error) {
          safeAck(ack, fail(error));
        }
      })();
    });

    socket.on('chat:roll', (payload, ack) => {
      void (async () => {
        try {
          if (!eventAllowed()) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком много запросов', 429)));
            return;
          }
          const input = ChatRollPayloadSchema.parse((payload ?? {}) as unknown);
          const roomCode = socket.data.roomCode;
          if (!roomCode) {
            throw new AppError('ERR_NOT_IN_ROOM', 'Сначала войдите в комнату');
          }
          const message = await service.sendRoll(roomCode, playerId, input.sides, input.count);
          safeAck(ack, { ok: true, data: message });
        } catch (error) {
          safeAck(ack, fail(error));
        }
      })();
    });

    socket.on('chat:flip', (ack) => {
      void (async () => {
        try {
          if (!eventAllowed()) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком много запросов', 429)));
            return;
          }
          const roomCode = socket.data.roomCode;
          if (!roomCode) {
            throw new AppError('ERR_NOT_IN_ROOM', 'Сначала войдите в комнату');
          }
          const message = await service.sendFlip(roomCode, playerId);
          safeAck(ack, { ok: true, data: message });
        } catch (error) {
          safeAck(ack, fail(error));
        }
      })();
    });

    socket.on('time:ping', (payload, ack) => {
      // Синхронизация времени: не даём превратить её в ack-амплификатор.
      if (!consume(timePings, `time:${socket.id}`, limits.timePingsPerSecond, 1_000)) {
        return;
      }
      const receivedAt = Date.now();
      const parsed = TimePingSchema.safeParse((payload ?? {}) as unknown);
      const pong: TimePong = {
        clientSentAt: parsed.success ? parsed.data.clientSentAt : 0,
        serverReceivedAt: receivedAt,
        serverSentAt: Date.now(),
      };
      safeAck(ack, pong);
    });

    socket.on('room:invite', (payload, ack) => {
      void (async () => {
        try {
          if (!eventAllowed()) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком много запросов', 429)));
            return;
          }
          if (!consume(joins, `invite:${playerId}`, 10, 60_000)) {
            safeAck(ack, fail(new AppError('ERR_RATE_LIMITED', 'Слишком много приглашений', 429)));
            return;
          }
          if (!presence || !session.userId) {
            throw new AppError('AUTH_REQUIRED', 'Приглашать могут только авторизованные игроки', 403);
          }
          const input = InviteToRoomSchema.parse(payload ?? {});
          const roomCode = boundRoom(input.roomCode);
          const fromUser = await service.profileForUser(session.userId);
          if (!fromUser) {
            throw new AppError('AUTH_REQUIRED', 'Профиль не найден', 401);
          }
          const actor = await service.getRoom(roomCode);
          const sent = await presence.invite(session.userId, input.targetUserId, {
            fromUser: {
              id: fromUser.id,
              displayName: fromUser.displayName,
              avatarUrl: fromUser.avatarUrl,
              frameId: fromUser.cosmetics.frameId,
            },
            roomCode,
            mode: actor.roomMeta.mode,
          });
          if (!sent) {
            throw new AppError('ERR_FRIEND_NOT_ONLINE', 'Друг не онлайн или не в друзьях', 409);
          }
          safeAck(ack, { ok: true });
        } catch (error) {
          safeAck(ack, fail(error));
        }
      })();
    });

    socket.on('disconnect', () => {
      if (ipHash) {
        const set = socketsByIp.get(ipHash);
        if (set) {
          set.delete(socket.id);
          if (set.size === 0) {
            socketsByIp.delete(ipHash);
          }
        }
      }
      void service.disconnect(socket);
      if (session.userId) {
        void presence?.unregister(session.userId, socket.id).catch(() => undefined);
      }
    });
  });
}
