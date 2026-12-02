import { createAvatar } from '@dicebear/core';
import { notionistsNeutral } from '@dicebear/collection';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

import { normalizeTimerConfig } from '@tabletop/game-codenames/core';
import {
  CreateRoomSchema,
  CreateSessionSchema,
  UpdateProfileSchema,
  DEFAULT_TIMER_CONFIG,
  PROTOCOL_VERSION,
  RoomCodeSchema,
} from '@tabletop/shared';

import type { AppConfig } from '../config';
import { guestAvatarSeed, guestAvatarUrl, sessionAvatarUrl } from '../auth/avatar';
import type { StoredSession, SessionStore } from '../auth/session';
import { sessionCookieOptions } from '../auth/session';
import {
  buildDiscordAuthorizeUrl,
  decodeOAuthState,
  discordAvatarUrl,
  discordDisplayName,
  discordOAuthConfigured,
  encodeOAuthState,
  exchangeDiscordCode,
  fetchDiscordProfile,
  newOAuthState,
  OAUTH_STATE_COOKIE,
  safeReturnTo,
} from '../auth/discord';
import { publicProfile } from '../users/types';
import { AppError } from '../errors';
import type { Persistence } from '../persistence';
import type { RoomService } from '../rooms/room-service';
import { hashIp } from '../security/network';

interface RouteDeps {
  config: AppConfig;
  service: RoomService;
  persistence: Persistence;
}

function sessionView(session: StoredSession, config: AppConfig) {
  const avatarUrl = sessionAvatarUrl(session, config.sessionSecret);
  return {
    playerId: session.playerId,
    nickname: session.nickname,
    ...(avatarUrl ? { avatarUrl } : {}),
  };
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

async function currentUser(request: FastifyRequest, deps: RouteDeps) {
  const token = request.cookies[deps.config.sessionCookie];
  if (!token) return null;
  const session = await deps.persistence.sessions.get(token);
  if (!session?.userId) return null;
  return deps.persistence.users.getById(session.userId);
}

function oauthStateCookieOptions(deps: RouteDeps) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: deps.config.cookieSecure,
    path: '/',
    maxAge: 600,
  };
}

export function registerHttpRoutes(app: FastifyInstance, deps: RouteDeps): void {
  app.get('/api/health', { config: { rateLimit: false } }, async (_request, reply) => {
    const storage = await deps.persistence.health();
    if (!storage.ok) {
      void reply.code(503);
    }
    return {
      ok: storage.ok,
      protocolVersion: PROTOCOL_VERSION,
      persistence: deps.persistence.mode,
      storage,
      now: Date.now(),
    };
  });

  app.get<{ Params: { seed: string } }>('/api/avatars/guest/:seed.svg', async (request, reply) => {
    let seed = request.params.seed;
    try {
      seed = decodeURIComponent(seed);
    } catch {
      // Fastify already decodes path params; malformed escapes stay as-is.
    }
    seed = seed.trim().slice(0, 64) || 'guest';
    const avatar = createAvatar(notionistsNeutral, {
      seed,
      size: 96,
      radius: 50,
      backgroundColor: ['e8dfd5', 'dbe4ee', 'e2e8d5', 'f2dfd7', 'e5dcf0', 'f0e6cc'],
    });
    reply.header('Content-Type', 'image/svg+xml; charset=utf-8');
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    reply.header('X-Content-Type-Options', 'nosniff');
    return reply.send(avatar.toString());
  });

  app.get('/api/session/me', async (request) => {
    const token = request.cookies[deps.config.sessionCookie];
    const session = token ? await deps.persistence.sessions.get(token) : null;
    return {
      session: session ? sessionView(session, deps.config) : null,
    };
  });

  app.get<{ Querystring: { returnTo?: string } }>('/api/auth/discord', async (request, reply) => {
    if (!discordOAuthConfigured(deps.config)) {
      throw new AppError('ERR_OAUTH_NOT_CONFIGURED', 'Discord OAuth не настроен', 503);
    }
    const returnTo = safeReturnTo(request.query.returnTo ?? '/');
    if (!returnTo) {
      throw new AppError('ERR_INVALID_RETURN_TO', 'Недопустимый returnTo', 400);
    }
    const state = newOAuthState();
    reply.setCookie(
      OAUTH_STATE_COOKIE,
      encodeOAuthState({ state, returnTo }, deps.config.sessionSecret),
      oauthStateCookieOptions(deps),
    );
    return reply.redirect(buildDiscordAuthorizeUrl(deps.config, state));
  });

  app.get<{ Querystring: { code?: string; state?: string } }>('/api/auth/discord/callback', async (request, reply) => {
    const cookieValue = request.cookies[OAUTH_STATE_COOKIE];
    const stored = decodeOAuthState(cookieValue, deps.config.sessionSecret);
    reply.clearCookie(OAUTH_STATE_COOKIE, { path: '/' });
    if (!stored || !request.query.state || stored.state !== request.query.state) {
      throw new AppError('ERR_OAUTH_STATE', 'Некорректный OAuth state', 400);
    }
    if (!request.query.code) {
      throw new AppError('ERR_OAUTH_CODE', 'Discord не вернул код', 400);
    }
    const accessToken = await exchangeDiscordCode(deps.config, request.query.code);
    const profile = await fetchDiscordProfile(accessToken);
    const user = await deps.persistence.users.upsertDiscord({
      discordId: profile.id,
      discordUsername: profile.username,
      avatarUrl: discordAvatarUrl(profile),
      displayName: discordDisplayName(profile),
    });
    const oldToken = request.cookies[deps.config.sessionCookie];
    const oldSession = oldToken ? await deps.persistence.sessions.get(oldToken) : null;
    const playerId = oldSession && !oldSession.userId ? oldSession.playerId : undefined;
    const { token } = await deps.persistence.sessions.createAuthenticated({
      ...(playerId ? { playerId } : {}),
      userId: user.id,
      nickname: user.displayName,
      ipHash: hashIp(request.ip, deps.config.security.ipHashSecret),
    });
    if (oldToken && oldSession && !oldSession.userId) {
      await deps.persistence.sessions.remove(oldToken);
    }
    reply.setCookie(deps.config.sessionCookie, token, sessionCookieOptions(deps.config));
    return reply.redirect(stored.returnTo);
  });

  app.get('/api/auth/me', async (request) => {
    const user = await currentUser(request, deps);
    return { user: user ? publicProfile(user) : null };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const token = request.cookies[deps.config.sessionCookie];
    if (token) await deps.persistence.sessions.remove(token);
    reply.clearCookie(deps.config.sessionCookie, { path: '/' });
    return { ok: true };
  });

  app.get<{ Params: { userId: string } }>('/api/profiles/:userId', async (request, reply) => {
    const user = await deps.persistence.users.getById(request.params.userId);
    if (!user) {
      void reply.code(404);
      return { error: { code: 'ERR_PROFILE_NOT_FOUND', message: 'Профиль не найден' } };
    }
    return { profile: publicProfile(user) };
  });

  app.patch('/api/profile', async (request, reply) => {
    const sessionToken = request.cookies[deps.config.sessionCookie];
    const session = sessionToken ? await deps.persistence.sessions.get(sessionToken) : null;
    if (!session?.userId) {
      unauthorized(reply);
      return;
    }
    const { avatarDataUrl, ...input } = UpdateProfileSchema.parse(request.body ?? {});
    const updated = await deps.persistence.users.updateProfile(session.userId, {
      ...input,
      ...(avatarDataUrl !== undefined ? { avatarUrl: avatarDataUrl } : {}),
    });
    if (!updated) {
      void reply.code(404);
      return { error: { code: 'ERR_PROFILE_NOT_FOUND', message: 'Профиль не найден' } };
    }
    const profile = publicProfile(updated);
    deps.service.updateProfileForUser(updated.id, profile);
    return { profile };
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
    const avatarUrl = guestAvatarUrl(guestAvatarSeed(ipHash, deps.config.sessionSecret, input.nickname));
    const { token, session } = await deps.persistence.sessions.create(input.nickname, ipHash, avatarUrl);
    reply.setCookie(deps.config.sessionCookie, token, sessionCookieOptions(deps.config));
    return {
      session: sessionView(session, deps.config),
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
    const hostUser = current.session.userId
      ? await deps.persistence.users.getById(current.session.userId)
      : null;
    const hostView = sessionView(current.session, deps.config);
    const actor = await deps.service.createRoom(
      {
        playerId: current.session.playerId,
        nickname: current.session.nickname,
        profile: hostUser ? publicProfile(hostUser) : null,
        ...(hostView.avatarUrl ? { avatarUrl: hostView.avatarUrl } : {}),
      },
      {
        mode: input.mode ?? 'casual',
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
