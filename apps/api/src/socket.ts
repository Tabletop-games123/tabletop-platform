import { z } from 'zod';

import {
  ChatSendSchema,
  CHAT_MAX_LENGTH,
  CommandEnvelopeSchema,
  GameActionSchema,
  HostActionSchema,
  MemberUpdateSchema,
  normalizeUserText,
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

import type { AppConfig } from './config';
import type { StoredSession, SessionStore } from './auth/session';
import { readCookie } from './auth/session';
import { AppError, errorCodeOf, isAppError } from './errors';
import type { GameServer, GameSocket, RoomService } from './rooms/room-service';

const JoinInputSchema = z.strictObject({
  code: RoomCodeSchema,
  displayName: z.string().max(40).optional(),
  lastRevision: z.number().int().nonnegative().optional(),
});

function fail(error: unknown): { ok: false; code: ErrorCode; message?: string } {
  return {
    ok: false,
    code: errorCodeOf(error) as ErrorCode,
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

function rejected(commandId: string, error: unknown): CommandAck {
  return {
    commandId,
    status: 'rejected',
    errorCode: errorCodeOf(error) as ErrorCode,
    serverNow: Date.now(),
  };
}

export function setupSocket(
  io: GameServer,
  service: RoomService,
  sessions: SessionStore,
  config: AppConfig,
): void {
  io.use((socket, next) => {
    void (async () => {
      const token = readCookie(socket.handshake.headers.cookie, config.sessionCookie);
      if (!token) {
        next(new Error('AUTH_REQUIRED'));
        return;
      }
      const session = await sessions.get(token);
      if (!session) {
        next(new Error('AUTH_REQUIRED'));
        return;
      }
      (socket as GameSocket).data.session = session;
      next();
    })().catch(() => next(new Error('AUTH_REQUIRED')));
  });

  io.on('connection', (socketRaw) => {
    const socket = socketRaw as GameSocket;
    const session: StoredSession = socket.data.session;
    const playerId = session.playerId;

    socket.on('room:join', (payload, ack) => {
      void (async () => {
        try {
          const input = JoinInputSchema.parse((payload ?? {}) as unknown);
          const nickname = input.displayName
            ? normalizeUserText(input.displayName, 20) || session.nickname
            : session.nickname;
          const { state, chat } = await service.join(input.code, playerId, nickname, socket);
          for (const message of chat) {
            socket.emit('chat:message', message as never);
          }
          ack({ ok: true, data: state } as never);
        } catch (error) {
          ack(fail(error) as never);
        }
      })();
    });

    socket.on('room:leave', (ack) => {
      void (async () => {
        try {
          if (socket.data.roomCode) {
            await service.disconnect(socket);
            delete socket.data.roomCode;
          }
          ack({ ok: true } as never);
        } catch (error) {
          ack(fail(error) as never);
        }
      })();
    });

    socket.on('game:action', (raw, ack) => {
      void (async () => {
        try {
          const envelope = parseEnvelope(GameActionSchema, raw as unknown);
          const result = await service.act(
            envelope.roomCode,
            playerId,
            envelope.matchId ?? '',
            envelope.commandId,
            envelope.payload,
          );
          ack({
            commandId: envelope.commandId,
            status: result.status,
            revision: result.revision,
            serverNow: Date.now(),
          });
        } catch (error) {
          ack(rejected(commandIdOf(raw), error));
        }
      })();
    });

    socket.on('room:seat_change', (raw, ack) => {
      void (async () => {
        try {
          const envelope = parseEnvelope(SeatChangeSchema, raw as unknown);
          await service.seat(envelope.roomCode, playerId, envelope.payload as SeatChange);
          ack({ commandId: envelope.commandId, status: 'accepted', serverNow: Date.now() });
        } catch (error) {
          ack(rejected(commandIdOf(raw), error));
        }
      })();
    });

    socket.on('room:member_update', (raw, ack) => {
      void (async () => {
        try {
          const envelope = parseEnvelope(MemberUpdateSchema, raw as unknown);
          await service.updateMember(envelope.roomCode, playerId, envelope.payload as MemberUpdate);
          ack({ commandId: envelope.commandId, status: 'accepted', serverNow: Date.now() });
        } catch (error) {
          ack(rejected(commandIdOf(raw), error));
        }
      })();
    });

    socket.on('room:update_settings', (raw, ack) => {
      void (async () => {
        try {
          const envelope = parseEnvelope(UpdateSettingsSchema, raw as unknown);
          await service.updateSettings(envelope.roomCode, playerId, envelope.payload as UpdateSettings);
          ack({ commandId: envelope.commandId, status: 'accepted', serverNow: Date.now() });
        } catch (error) {
          ack(rejected(commandIdOf(raw), error));
        }
      })();
    });

    socket.on('room:host_action', (raw, ack) => {
      void (async () => {
        try {
          const envelope = parseEnvelope(HostActionSchema, raw as unknown);
          await service.hostAction(envelope.roomCode, playerId, envelope.payload as HostAction);
          ack({ commandId: envelope.commandId, status: 'accepted', serverNow: Date.now() });
        } catch (error) {
          ack(rejected(commandIdOf(raw), error));
        }
      })();
    });

    socket.on('chat:send', (payload, ack) => {
      void (async () => {
        try {
          const input = ChatSendSchema.parse((payload ?? {}) as unknown);
          const text = normalizeUserText(input.text, CHAT_MAX_LENGTH);
          if (!text) {
            throw new AppError('ERR_INVALID_PAYLOAD', 'Пустое сообщение');
          }
          if (!socket.data.roomCode) {
            throw new AppError('ERR_NOT_IN_ROOM', 'Сначала войдите в комнату');
          }
          await service.sendChat(socket.data.roomCode, playerId, text);
          ack({ ok: true } as never);
        } catch (error) {
          ack(fail(error) as never);
        }
      })();
    });

    socket.on('time:ping', (payload, ack) => {
      const receivedAt = Date.now();
      const parsed = TimePingSchema.safeParse((payload ?? {}) as unknown);
      const pong: TimePong = {
        clientSentAt: parsed.success ? parsed.data.clientSentAt : 0,
        serverReceivedAt: receivedAt,
        serverSentAt: Date.now(),
      };
      ack(pong);
    });

    socket.on('disconnect', () => {
      void service.disconnect(socket);
    });
  });
}
