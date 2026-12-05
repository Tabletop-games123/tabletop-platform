import { createAvatar } from '@dicebear/core';
import { notionistsNeutral } from '@dicebear/collection';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

import { normalizeTimerConfig } from '@tabletop/game-codenames/core';
import {
  BANNER_CATALOG,
  CreateProfileCommentSchema,
  CreateRoomSchema,
  CreateSessionSchema,
  FRAME_CATALOG,
  DictionaryWordQuerySchema,
  FriendRequestSchema,
  InviteToRoomSchema,
  TITLE_CATALOG,
  UpdateProfileSchema,
  DEFAULT_TIMER_CONFIG,
  PROTOCOL_VERSION,
  RoomCodeSchema,
  isKnownTitle,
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
import { getSharedDictionaryService, type DictionaryService } from '../dictionary/service';
import { publicProfile } from '../users/types';
import { reconcileUserCosmetics } from '../users/cosmetics-sync';
import { AppError } from '../errors';
import type { Persistence } from '../persistence';
import type { RoomService } from '../rooms/room-service';
import type { PresenceService } from '../social/presence';
import { socialUser } from '../social/types';
import { SlidingWindowLimiter } from '../security/rate-limit';
import { hashIp } from '../security/network';
import { serverMetrics } from '../observability';
import {
  commentCache,
  commentCacheKey,
  cosmeticCatalogCache,
  etagOf,
  etagOfBuffer,
  invalidateComments,
  invalidateProfile,
  profileCache,
  rememberCommentKey,
} from '../cache';

interface RouteDeps {
  config: AppConfig;
  service: RoomService;
  persistence: Persistence;
  presence?: PresenceService;
  dictionary?: DictionaryService;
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

function bearerTokenOf(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header) return null;
  const [scheme, value] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && value ? value : null;
}

function sessionTokenOf(request: FastifyRequest, deps: RouteDeps): string | null {
  const bearer = deps.config.nodeEnv !== 'production' ? bearerTokenOf(request) : null;
  return bearer ?? request.cookies[deps.config.sessionCookie] ?? null;
}

async function requireSession(
  request: FastifyRequest,
  reply: FastifyReply,
  deps: RouteDeps,
): Promise<{ token: string; session: StoredSession } | null> {
  const token = sessionTokenOf(request, deps);
  if (!token) {
    unauthorized(reply);
    return null;
  }
  const session = await deps.persistence.sessions.get(token);
  if (!session) {
    unauthorized(reply);
    return null;
  }
  if (session.userId) {
    const user = await deps.persistence.users.getById(session.userId);
    if (user?.isBanned) {
      void reply.code(403).send({
        error: { code: 'ERR_USER_BANNED', message: 'Аккаунт заблокирован.' },
      });
      return null;
    }
  }
  return { token, session };
}

async function currentUser(request: FastifyRequest, deps: RouteDeps) {
  const token = sessionTokenOf(request, deps);
  if (!token) return null;
  const session = await deps.persistence.sessions.get(token);
  if (!session?.userId) return null;
  const user = await deps.persistence.users.getById(session.userId);
  if (!user || user.isBanned) return null;
  return user;
}

async function cosmeticCatalog(deps: RouteDeps) {
  const cached = cosmeticCatalogCache.get('active');
  if (cached) {
    return cached.items;
  }
  const items = await deps.persistence.admin.listCosmetics();
  const active = items
    .filter((item) => item.isActive)
    .map((item) => ({
      id: item.id,
      slug: item.slug,
      category: item.category,
      label: item.label,
      description: item.description,
      styleConfig: item.styleConfig,
      assetId: item.assetId,
    }));
  cosmeticCatalogCache.set('active', { etag: etagOf(active), items: active });
  return active;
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
  const commentLimiter = new SlidingWindowLimiter();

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

  app.post('/internal/drain', { config: { rateLimit: false } }, async (request, reply) => {
    const secret = request.headers['x-internal-secret'];
    if (!deps.config.internalSecret || secret !== deps.config.internalSecret) {
      void reply.code(404);
      return { error: { code: 'ERR_NOT_FOUND', message: 'Маршрут не найден' } };
    }
    const { activeMatches } = deps.service.beginDrain();
    return { ok: true, activeMatches };
  });

  app.get('/internal/metrics', { config: { rateLimit: false } }, async (request, reply) => {
    const secret = request.headers['x-internal-secret'];
    if (!deps.config.internalSecret || secret !== deps.config.internalSecret) {
      void reply.code(404);
      return { error: { code: 'ERR_NOT_FOUND', message: 'Маршрут не найден' } };
    }
    return {
      ok: true,
      uptimeSeconds: Math.round(process.uptime()),
      liveSockets: deps.service.liveSocketCount(),
      ...deps.service.metrics(),
      ...serverMetrics.snapshot(),
    };
  });

  app.get<{ Querystring: { word?: string } }>('/api/dictionary/check', {
    config: {
      rateLimit: {
        max: deps.config.security.limits.dictionaryCheckPerMinute,
        timeWindow: '1 minute',
      },
    },
  }, async (request) => {
    const parsed = DictionaryWordQuerySchema.parse({ word: request.query.word ?? '' });
    const dictionary = deps.dictionary ?? getSharedDictionaryService();
    return dictionary.checkWord(parsed.word);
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
    const token = sessionTokenOf(request, deps);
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
    if (user.isBanned) {
      void reply.code(403);
      return { error: { code: 'ERR_BANNED', message: 'Аккаунт заблокирован администратором' } };
    }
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

  app.get('/api/auth/me', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const rawUser = await currentUser(request, deps);
    const user = rawUser
      ? await reconcileUserCosmetics(rawUser.id, {
          users: deps.persistence.users,
          admin: deps.persistence.admin,
          service: deps.service,
        })
      : null;
    const hasPlus = user?.entitlements?.hasPlus === true;
    const available = user
      ? await deps.persistence.admin.availableCosmetics(user.id, hasPlus, user.cosmetics.badgeIds)
      : [];
    return {
      user: user
        ? {
            ...publicProfile(user),
            isAdmin: deps.config.adminDiscordIds.includes(user.discordId),
            availableCosmetics: available.map((item) => item.slug),
            cosmeticCatalog: await cosmeticCatalog(deps),
          }
        : null,
    };
  });

  app.get<{ Params: { id: string } }>('/api/assets/:id', async (request, reply) => {
    const asset = await deps.persistence.admin.getAsset(request.params.id);
    if (!asset) {
      void reply.code(404);
      return { error: { code: 'ERR_ASSET_NOT_FOUND', message: 'Ассет не найден' } };
    }
    const etag = etagOfBuffer(asset.data);
    reply.header('ETag', etag);
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    reply.header('X-Content-Type-Options', 'nosniff');
    if (request.headers['if-none-match'] === etag) {
      return reply.code(304).send();
    }
    reply.header('Content-Type', asset.mimeType);
    if (asset.mimeType === 'image/svg+xml') {
      reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
    }
    return reply.send(asset.data);
  });

  app.get('/api/cosmetics/catalog', async (request, reply) => {
    const items = await cosmeticCatalog(deps);
    const etag = cosmeticCatalogCache.get('active')?.etag ?? etagOf(items);
    reply.header('ETag', etag);
    reply.header('Cache-Control', 'public, max-age=15, must-revalidate');
    if (request.headers['if-none-match'] === etag) {
      return reply.code(304).send();
    }
    return { items };
  });

  app.get('/api/maintenance', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return {
      enabled: deps.service.isMaintenance(),
      message: deps.service.maintenanceBanner(),
    };
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const token = sessionTokenOf(request, deps);
    if (token) await deps.persistence.sessions.remove(token);
    reply.clearCookie(deps.config.sessionCookie, { path: '/' });
    return { ok: true };
  });

  app.get<{ Params: { userId: string } }>('/api/profiles/:userId', async (request, reply) => {
    const userId = request.params.userId;
    const catalog = await cosmeticCatalog(deps);
    let profile = profileCache.get(userId);
    if (!profile) {
      const user = await reconcileUserCosmetics(userId, {
        users: deps.persistence.users,
        admin: deps.persistence.admin,
        service: deps.service,
      });
      if (!user) {
        reply.header('Cache-Control', 'private, no-store');
        void reply.code(404);
        return { error: { code: 'ERR_PROFILE_NOT_FOUND', message: 'Профиль не найден' } };
      }
      profile = publicProfile(user);
      profileCache.set(userId, profile);
    }
    const viewer = await currentUser(request, deps);
    const isSelf = viewer?.id === userId;
    const availableCosmetics = isSelf && viewer
      ? (await deps.persistence.admin.availableCosmetics(
          viewer.id,
          viewer.entitlements?.hasPlus === true,
          viewer.cosmetics.badgeIds,
        )).map((item) => item.slug)
      : undefined;
    const payload = {
      profile: {
        ...profile,
        cosmeticCatalog: catalog,
        ...(availableCosmetics ? { availableCosmetics } : {}),
      },
    };
    const etag = etagOf(payload);
    reply.header('ETag', etag);
    reply.header('Cache-Control', 'private, max-age=30');
    if (request.headers['if-none-match'] === etag) {
      return reply.code(304).send();
    }
    return payload;
  });

  app.patch('/api/profile', { bodyLimit: 1024 * 1024 }, async (request, reply) => {
    const sessionToken = sessionTokenOf(request, deps);
    const session = sessionToken ? await deps.persistence.sessions.get(sessionToken) : null;
    if (!session?.userId) {
      unauthorized(reply);
      return;
    }
    const current = await deps.persistence.users.getById(session.userId);
    if (!current) {
      void reply.code(404);
      return { error: { code: 'ERR_PROFILE_NOT_FOUND', message: 'Профиль не найден' } };
    }
    if (current.isBanned) {
      void reply.code(403);
      return { error: { code: 'ERR_USER_BANNED', message: 'Аккаунт заблокирован.' } };
    }

    const { avatarDataUrl, visibleBadgeIds, ...input } = UpdateProfileSchema.parse(request.body ?? {});
    const hasPlus = current.entitlements?.hasPlus === true;
    const available = await deps.persistence.admin.availableCosmetics(
      session.userId,
      hasPlus,
      current.cosmetics.badgeIds,
    );

    const SUPPORTER_BUILTINS = new Set(['supporter_gold', 'supporter_prism', 'table_keeper']);

    if (input.bannerId !== undefined) {
      const isFree = BANNER_CATALOG.some((item) => item.id === input.bannerId) && !SUPPORTER_BUILTINS.has(input.bannerId);
      const isOwned = available.some((item) => item.category === 'banner' && item.slug === input.bannerId);
      if (!isFree && !isOwned) {
        throw new AppError('ERR_BANNER_NOT_OWNED', 'Баннер недоступен', 400);
      }
    }

    if (input.frameId !== undefined) {
      const isFree = FRAME_CATALOG.some((item) => item.id === input.frameId) && !SUPPORTER_BUILTINS.has(input.frameId);
      const isOwned = available.some((item) => item.category === 'frame' && item.slug === input.frameId);
      if (!isFree && !isOwned) {
        throw new AppError('ERR_FRAME_NOT_OWNED', 'Рамка недоступна', 400);
      }
    }

    if (input.titleId) {
      const isFree = isKnownTitle(input.titleId) && !SUPPORTER_BUILTINS.has(input.titleId);
      const isOwned = available.some((item) => item.category === 'title' && item.slug === input.titleId);
      if (!isFree && !isOwned) {
        throw new AppError('ERR_TITLE_NOT_OWNED', 'Титул недоступен', 400);
      }
    }

    if (visibleBadgeIds) {
      const owned = new Set([
        ...current.cosmetics.badgeIds,
        ...available.filter((item) => item.category === 'badge').map((item) => item.slug),
      ]);
      const unique = [...new Set(visibleBadgeIds)];
      if (unique.some((id) => !owned.has(id))) {
        throw new AppError('ERR_INVALID_BADGE', 'Можно показывать только полученные значки', 400);
      }
      (input as { visibleBadgeIds?: string[] }).visibleBadgeIds = unique;
    }

    let uploadedAvatarUrl: string | undefined;
    if (avatarDataUrl !== undefined) {
      const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(avatarDataUrl);
      if (!match?.[1] || !match[2]) {
        throw new AppError('ERR_VALIDATION', 'Недопустимый формат аватарки', 400);
      }
      const raw = Buffer.from(match[2], 'base64');
      if (raw.byteLength > 512 * 1024) {
        throw new AppError('ERR_FILE_TOO_LARGE', 'Аватар не должен превышать 512 КБ', 413);
      }
      const asset = await deps.persistence.admin.uploadAsset(match[1], raw);
      uploadedAvatarUrl = `/api/assets/${asset.id}`;
    }

    const updated = await deps.persistence.users.updateProfile(session.userId, {
      ...input,
      ...(uploadedAvatarUrl !== undefined ? { avatarUrl: uploadedAvatarUrl } : {}),
    });
    if (!updated) {
      void reply.code(404);
      return { error: { code: 'ERR_PROFILE_NOT_FOUND', message: 'Профиль не найден' } };
    }
    const profile = publicProfile(updated);
    invalidateProfile(updated.id);
    invalidateComments(updated.id);
    deps.service.updateProfileForUser(updated.id, profile);
    reply.header('Cache-Control', 'no-store');
    return {
      profile: {
        ...profile,
        availableCosmetics: available.map((item) => item.slug),
        cosmeticCatalog: await cosmeticCatalog(deps),
      },
    };
  });

  app.get<{
    Params: { userId: string };
    Querystring: { limit?: string; offset?: string; cursor?: string };
  }>('/api/profiles/:userId/comments', async (request, reply) => {
    const profileId = request.params.userId;
    if (!profileCache.has(profileId)) {
      const profile = await deps.persistence.users.getById(profileId);
      if (!profile) {
        void reply.code(404);
        return { error: { code: 'ERR_PROFILE_NOT_FOUND', message: 'Профиль не найден' } };
      }
      profileCache.set(profileId, publicProfile(profile));
    }
    const limit = Math.min(50, Math.max(1, Number(request.query.limit) || 20));
    const offset = Math.max(0, Number(request.query.offset) || 0);
    const cursor = request.query.cursor?.trim() || undefined;
    const cacheKey = commentCacheKey(profileId, limit, offset, cursor);
    const cached = commentCache.get(cacheKey);
    if (cached) {
      reply.header('ETag', cached.etag);
      reply.header('Cache-Control', 'private, max-age=120');
      if (request.headers['if-none-match'] === cached.etag) {
        return reply.code(304).send();
      }
      return cached.data;
    }
    const data = await deps.persistence.comments.list(profileId, limit, offset, cursor);
    const etag = etagOf(data);
    commentCache.set(cacheKey, { etag, data });
    rememberCommentKey(profileId, cacheKey);
    reply.header('ETag', etag);
    reply.header('Cache-Control', 'private, max-age=120');
    return data;
  });

  app.post<{ Params: { userId: string } }>('/api/profiles/:userId/comments', async (request, reply) => {
    const current = await requireSession(request, reply, deps);
    if (!current?.session.userId) {
      if (current) unauthorized(reply);
      return;
    }
    if (!await deps.persistence.users.getById(request.params.userId)) {
      void reply.code(404);
      return { error: { code: 'ERR_PROFILE_NOT_FOUND', message: 'Профиль не найден' } };
    }
    const input = CreateProfileCommentSchema.parse(request.body ?? {});
    if (!commentLimiter.consume(`comment:${current.session.userId}`, 1, 10_000).allowed) {
      throw new AppError('ERR_RATE_LIMITED', 'Комментарий можно отправлять раз в 10 секунд', 429);
    }
    const comment = await deps.persistence.comments.create(
      request.params.userId,
      current.session.userId,
      input.content,
    );
    if (!comment) {
      void reply.code(404);
      return { error: { code: 'ERR_PROFILE_NOT_FOUND', message: 'Профиль не найден' } };
    }
    invalidateComments(request.params.userId);
    void reply.code(201);
    return { comment };
  });

  app.delete<{ Params: { userId: string; commentId: string } }>(
    '/api/profiles/:userId/comments/:commentId',
    async (request, reply) => {
      const current = await requireSession(request, reply, deps);
      if (!current?.session.userId) {
        if (current) unauthorized(reply);
        return;
      }
      const comment = await deps.persistence.comments.get(request.params.commentId);
      if (!comment || comment.profileUserId !== request.params.userId) {
        void reply.code(404);
        return { error: { code: 'ERR_COMMENT_NOT_FOUND', message: 'Комментарий не найден' } };
      }
      if (comment.authorUserId !== current.session.userId && comment.profileUserId !== current.session.userId) {
        throw new AppError('ERR_FORBIDDEN', 'Удалить комментарий может только автор или владелец профиля', 403);
      }
      await deps.persistence.comments.remove(comment.id);
      invalidateComments(comment.profileUserId);
      return { ok: true };
    },
  );

  app.get('/api/friends', async (request, reply) => {
    const current = await requireSession(request, reply, deps);
    if (!current?.session.userId) {
      if (current) unauthorized(reply);
      return;
    }
    const userId = current.session.userId;
    const lists = await deps.persistence.friends.list(userId);
    const otherIds = [
      ...lists.friends.map((link) => (link.requesterId === userId ? link.addresseeId : link.requesterId)),
      ...lists.incoming.map((link) => link.requesterId),
      ...lists.outgoing.map((link) => link.addresseeId),
    ];
    const users = await deps.persistence.users.getByIds(otherIds);
    const userById = new Map(users.map((user) => [user.id, socialUser(user)]));
    const friends = [];
    for (const link of lists.friends) {
      const otherId = link.requesterId === userId ? link.addresseeId : link.requesterId;
      const user = userById.get(otherId);
      if (!user) continue;
      const presence = deps.presence?.status(otherId) ?? { status: 'offline' as const, roomCode: null };
      friends.push({ user, ...presence });
    }
    const incoming = [];
    for (const link of lists.incoming) {
      const user = userById.get(link.requesterId);
      if (user) incoming.push({ id: link.id, user, createdAt: link.createdAt });
    }
    const outgoing = [];
    for (const link of lists.outgoing) {
      const user = userById.get(link.addresseeId);
      if (user) outgoing.push({ id: link.id, user, createdAt: link.createdAt });
    }
    return { friends, incoming, outgoing };
  });

  app.get<{ Querystring: { q?: string } }>('/api/users/search', async (request, reply) => {
    const current = await requireSession(request, reply, deps);
    if (!current?.session.userId) {
      if (current) unauthorized(reply);
      return;
    }
    const query = (request.query.q ?? '').trim().slice(0, 64);
    if (query.length < 2) {
      return { users: [] };
    }
    const found = await deps.persistence.users.search(query, current.session.userId, 10);
    return { users: found.map(socialUser) };
  });

  app.post('/api/friends/request', async (request, reply) => {
    const current = await requireSession(request, reply, deps);
    if (!current?.session.userId) {
      if (current) unauthorized(reply);
      return;
    }
    const input = FriendRequestSchema.parse(request.body ?? {});
    if (!await deps.persistence.users.getById(input.targetUserId)) {
      void reply.code(404);
      return { error: { code: 'ERR_PROFILE_NOT_FOUND', message: 'Пользователь не найден' } };
    }
    const result = await deps.persistence.friends.request(current.session.userId, input.targetUserId);
    if (result.status === 'self') {
      throw new AppError('ERR_INVALID_TARGET', 'Нельзя добавить себя в друзья', 400);
    }
    return { status: result.status };
  });

  app.post<{ Params: { requestId: string } }>('/api/friends/:requestId/accept', async (request, reply) => {
    const current = await requireSession(request, reply, deps);
    if (!current?.session.userId) {
      if (current) unauthorized(reply);
      return;
    }
    const link = await deps.persistence.friends.accept(request.params.requestId, current.session.userId);
    if (!link) {
      void reply.code(404);
      return { error: { code: 'ERR_FRIEND_REQUEST_NOT_FOUND', message: 'Заявка не найдена' } };
    }
    return { ok: true };
  });

  app.post<{ Params: { requestId: string } }>('/api/friends/:requestId/decline', async (request, reply) => {
    const current = await requireSession(request, reply, deps);
    if (!current?.session.userId) {
      if (current) unauthorized(reply);
      return;
    }
    const removed = await deps.persistence.friends.decline(request.params.requestId, current.session.userId);
    if (!removed) {
      void reply.code(404);
      return { error: { code: 'ERR_FRIEND_REQUEST_NOT_FOUND', message: 'Заявка не найдена' } };
    }
    return { ok: true };
  });

  app.delete<{ Params: { friendUserId: string } }>('/api/friends/:friendUserId', async (request, reply) => {
    const current = await requireSession(request, reply, deps);
    if (!current?.session.userId) {
      if (current) unauthorized(reply);
      return;
    }
    const removed = await deps.persistence.friends.remove(current.session.userId, request.params.friendUserId);
    if (!removed) {
      void reply.code(404);
      return { error: { code: 'ERR_FRIEND_NOT_FOUND', message: 'Друг не найден' } };
    }
    return { ok: true };
  });

  app.post<{ Params: { code: string } }>('/api/rooms/:code/invite', async (request, reply) => {
    const current = await requireSession(request, reply, deps);
    if (!current?.session.userId) {
      if (current) unauthorized(reply);
      return;
    }
    if (!deps.presence) {
      throw new AppError('ERR_INVITES_UNAVAILABLE', 'Приглашения временно недоступны', 503);
    }
    const input = InviteToRoomSchema.parse(request.body ?? {});
    const roomCode = RoomCodeSchema.parse(request.params.code);
    if (input.roomCode !== roomCode || deps.presence.status(current.session.userId).roomCode !== roomCode) {
      throw new AppError('ERR_NOT_IN_ROOM', 'Сначала войдите в комнату', 403);
    }
    const actor = await deps.service.getRoom(roomCode);
    const user = await deps.persistence.users.getById(current.session.userId);
    if (!user) {
      unauthorized(reply);
      return;
    }
    const sent = await deps.presence.invite(current.session.userId, input.targetUserId, {
      fromUser: socialUser(user),
      roomCode,
      mode: actor.roomMeta.mode,
    });
    if (!sent) {
      throw new AppError('ERR_FRIEND_NOT_ONLINE', 'Друг не онлайн или не в друзьях', 409);
    }
    return { ok: true };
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
    const token = sessionTokenOf(request, deps);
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
    if (input.gameId !== 'cluekeys' && input.gameId !== 'hat') {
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
        creatorKey: current.session.userId ?? current.session.playerId,
        profile: hostUser ? publicProfile(hostUser) : null,
        ...(hostView.avatarUrl ? { avatarUrl: hostView.avatarUrl } : {}),
      },
      {
        gameId: input.gameId,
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
    const statusCode = typeof (error as { statusCode?: unknown })?.statusCode === 'number'
      ? (error as { statusCode: number }).statusCode
      : 500;
    if (statusCode >= 400 && statusCode < 500) {
      reply.log.warn({ statusCode, err: error }, 'client error');
      const code = statusCode === 429
        ? 'ERR_RATE_LIMITED'
        : statusCode === 413
          ? 'ERR_FILE_TOO_LARGE'
          : 'ERR_VALIDATION';
      const message = (error as { message?: string })?.message || 'Ошибка запроса';
      void reply.code(statusCode).send({ error: { code, message } });
      return;
    }
    reply.log.error(error);
    void reply.code(500).send({
      error: { code: 'ERR_INTERNAL', message: 'Внутренняя ошибка сервера' },
    });
  });
}
