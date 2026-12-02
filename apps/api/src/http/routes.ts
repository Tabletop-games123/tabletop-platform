import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

import { normalizeTimerConfig } from '@tabletop/game-codenames/core';
import {
  CreateRoomSchema,
  CreateSessionSchema,
  DEFAULT_TIMER_CONFIG,
  PROTOCOL_VERSION,
  RoomCodeSchema,
} from '@tabletop/shared';

import type { AppConfig } from '../config';
import type { StoredSession, SessionStore } from '../auth/session';
import { sessionCookieOptions } from '../auth/session';
import { AppError } from '../errors';
import type { Persistence } from '../persistence';
import type { RoomService } from '../rooms/room-service';
import { hashIp } from '../security/network';

interface RouteDeps {
  config: AppConfig;
  service: RoomService;
  persistence: Persistence;
}

function unauthorized(reply: FastifyReply): void {
  void reply.code(401).send({
    error: { code: 'AUTH_REQUIRED', message: 'Сессия не найдена. Введите ник ещё раз.' },
  });
}

async function requireSession(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: RouteDeps,
): Promise<{ token: string; session: StoredSession } | null> {
  const token = request.cookies[deps.config.sessionCookie];
  if (!token) {
    unauthorized(reply);
    return null;
  }
  const session = await deps.persistence.sessions.get(token);
  if (!session) {
    unauthorized(reply);
    return null;
  }
  return { token, session };
}

export function registerHttpRoutes(app: FastifyInstance, deps: RouteDeps): void {
  app.get('/api/health', { config: { rateLimit: false } }, async () => ({
    ok: true,
    protocolVersion: PROTOCOL_VERSION,
    persistence: deps.persistence.mode,
    now: Date.now(),
  }));

  app.get('/api/session/me', async (request) => {
    const token = request.cookies[deps.config.sessionCookie];
    const session = token ? await deps.persistence.sessions.get(token) : null;
    return {
      session: session
        ? { playerId: session.playerId, nickname: session.nickname }
        : null,
    };
  });

  app.post('/api/session', {
    config: {
      rateLimit: {
        max: deps.config.security.limits.sessionCreatePerMinute,
        timeWindow: '1 minute',
      },
    },
  }, async (request, reply) => {
    const input = CreateSessionSchema.parse(request.body);
    const ipHash = hashIp(request.ip, deps.config.security.ipHashSecret);
    const { token, session } = await deps.persistence.sessions.create(input.nickname, ipHash);
    reply.setCookie(deps.config.sessionCookie, token, sessionCookieOptions(deps.config));
    return {
      session: { playerId: session.playerId, nickname: session.nickname },
    };
  });

  app.post('/api/session/logout', async (request, reply) => {
    const token = request.cookies[deps.config.sessionCookie];
    if (token) {
      await deps.persistence.sessions.remove(token);
    }
    reply.clearCookie(deps.config.sessionCookie, { path: '/' });
    return { ok: true };
  });

  app.post('/api/rooms', {
    config: {
      rateLimit: {
        max: deps.config.security.limits.roomCreatePerHour,
        timeWindow: '1 hour',
      },
    },
  }, async (request, reply) => {
    const current = await requireSession(request, reply, deps);
    if (!current) {
      return;
    }
    const input = CreateRoomSchema.parse(request.body ?? {});
    if (input.gameId !== 'cluekeys') {
      throw new AppError('ERR_GAME_NOT_FOUND', 'Эта игра ещё не подключена', 404);
    }
    const actor = await deps.service.createRoom(
      { playerId: current.session.playerId, nickname: current.session.nickname },
      {
        mode: input.mode ?? 'casual',
        generationMode: input.generationMode,
        packSlugs: input.packSlugs,
        timerConfig: normalizeTimerConfig({
          enabled: input.timerConfig?.enabled ?? DEFAULT_TIMER_CONFIG.enabled,
          firstCaptainSeconds: input.timerConfig?.firstCaptainSeconds ?? DEFAULT_TIMER_CONFIG.firstCaptainSeconds,
          captainSeconds: input.timerConfig?.captainSeconds ?? DEFAULT_TIMER_CONFIG.captainSeconds,
          guessSeconds: input.timerConfig?.guessSeconds ?? DEFAULT_TIMER_CONFIG.guessSeconds,
          correctBonusSeconds: input.timerConfig?.correctBonusSeconds ?? DEFAULT_TIMER_CONFIG.correctBonusSeconds,
        }),
        privacy: input.privacy ?? 'unlisted',
      },
    );
    void reply.code(201);
    return {
      room: {
        code: actor.code,
        gameId: actor.roomMeta.gameId,
        url: `/room/${actor.code}`,
      },
    };
  });

  app.get('/api/rooms', {
    config: {
      rateLimit: {
        max: deps.config.security.limits.roomLookupPerMinute,
        timeWindow: '1 minute',
      },
    },
  }, async () => ({
    rooms: await deps.service.listPublicRooms(),
  }));

  app.get<{ Params: { code: string } }>('/api/rooms/:code', {
    config: {
      rateLimit: {
        max: deps.config.security.limits.roomLookupPerMinute,
        timeWindow: '1 minute',
      },
    },
  }, async (request, reply) => {
    const code = RoomCodeSchema.parse(request.params.code);
    try {
      return { room: await deps.service.summary(code) };
    } catch (error) {
      if (error instanceof AppError && error.code === 'ERR_ROOM_NOT_FOUND') {
        void reply.code(404);
      }
      throw error;
    }
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      void reply.code(400).send({
        error: {
          code: 'ERR_VALIDATION',
          message: error.issues[0]?.message ?? 'Некорректные данные',
        },
      });
      return;
    }
    if (error instanceof AppError) {
      void reply.code(error.statusCode).send({
        error: { code: error.code, message: error.message },
      });
      return;
    }
    reply.log.error(error);
    void reply.code(500).send({
      error: { code: 'ERR_INTERNAL', message: 'Внутренняя ошибка сервера' },
    });
  });
}
