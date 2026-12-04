import { z } from 'zod';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import { invalidateAllProfiles, invalidateCosmeticCatalog, invalidateProfile } from '../cache';
import type { AppConfig } from '../config';
import { reconcileUserCosmetics } from '../users/cosmetics-sync';
import { publicProfile } from '../users/types';
import type { Persistence } from '../persistence';
import type { RoomService } from '../rooms/room-service';
import type { UserRecord } from '../users/types';
import { serverMetrics } from '../observability';
import { SlidingWindowLimiter } from '../security/rate-limit';

interface AdminDeps {
  config: AppConfig;
  service: RoomService;
  persistence: Persistence;
}

declare module 'fastify' {
  interface FastifyRequest {
    adminUser?: UserRecord;
  }
}

const EntitlementsSchema = z.strictObject({
  hasPlus: z.boolean(),
  unlockedDecks: z.array(z.string().max(64)).max(50),
});

const BadgeSchema = z.strictObject({
  slug: z.string().regex(/^[a-z0-9_-]{2,40}$/),
  type: z.enum(['title', 'tag']),
  label: z.string().min(1).max(40),
  variant: z.string().max(24).default('neutral'),
  description: z.string().max(300).default(''),
});

function detectImageMime(data: Buffer): 'image/png' | 'image/webp' | 'image/svg+xml' | null {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  const head = data.toString('utf8', 0, Math.min(data.length, 512)).trimStart();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) return 'image/svg+xml';
  return null;
}

function sanitizeSvg(data: Buffer): Buffer {
  const dangerousScheme = /^\s*(?:javascript|vbscript|data)\s*:/i;
  const svg = data.toString('utf8')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<(foreignObject|iframe|object|embed)[\s\S]*?<\/\1>/gi, '')
    .replace(/<(foreignObject|iframe|object|embed)\b[^>]*\/?>/gi, '')
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(
      /\s(?:xlink:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
      (match, doubleQuoted, singleQuoted, bare) => {
        const value = String(doubleQuoted ?? singleQuoted ?? bare ?? '');
        return dangerousScheme.test(value) ? '' : match;
      },
    );
  return Buffer.from(svg, 'utf8');
}

function bearerTokenOf(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header) return null;
  const [scheme, value] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && value ? value : null;
}

function sessionTokenOf(request: FastifyRequest, config: AppConfig): string | null {
  const bearer = config.nodeEnv !== 'production' ? bearerTokenOf(request) : null;
  return bearer ?? request.cookies[config.sessionCookie] ?? null;
}

function hidden(reply: FastifyReply) {
  return reply.code(404).send({
    error: { code: 'ERR_NOT_FOUND', message: 'Маршрут не найден' },
  });
}

export function registerAdminRoutes(app: FastifyInstance, deps: AdminDeps): void {
  const limiter = new SlidingWindowLimiter();

  app.register(async (admin) => {
    admin.addHook('preHandler', async (request, reply) => {
      const token = sessionTokenOf(request, deps.config);
      const session = token ? await deps.persistence.sessions.get(token) : null;
      const user = session?.userId
        ? await deps.persistence.users.getById(session.userId)
        : null;
      if (!user || !deps.config.adminDiscordIds.includes(user.discordId)) {
        if (user) {
          app.log.warn(
            { userId: user.id, discordId: user.discordId, url: request.url },
            'admin access denied',
          );
        }
        return hidden(reply);
      }
      if (!limiter.consume(`admin:${user.id}`, 60, 60_000).allowed) {
        return reply.code(429).send({
          error: { code: 'ERR_RATE_LIMITED', message: 'Слишком много запросов' },
        });
      }
      request.adminUser = user;
    });

    admin.get('/metrics', async () => {
      const rooms = deps.service.adminRooms();
      const byGame = new Map<string, { rooms: number; players: number }>();
      for (const room of rooms) {
        const entry = byGame.get(room.gameId) ?? { rooms: 0, players: 0 };
        entry.rooms += 1;
        entry.players += room.connectedCount;
        byGame.set(room.gameId, entry);
      }
      return {
        uptimeSeconds: Math.round(process.uptime()),
        ...serverMetrics.snapshot(),
        users: await deps.persistence.admin.userStats(),
        maintenance: deps.service.isMaintenance(),
        maintenanceMessage: deps.service.maintenanceBanner(),
        liveSockets: deps.service.liveSocketCount(),
        ...deps.service.metrics(),
        games: [...byGame.entries()].map(([gameId, value]) => ({ gameId, ...value })),
      };
    });

    admin.get<{ Querystring: { q?: string; game?: string; status?: string } }>('/rooms', async (request) => {
      const q = (request.query.q ?? '').trim().toLowerCase();
      const game = (request.query.game ?? '').trim();
      const status = (request.query.status ?? '').trim();
      const rooms = deps.service.adminRooms().filter((room) => (
        (!q || room.key.toLowerCase().includes(q))
        && (!game || room.gameId === game)
        && (!status || room.status === status)
      ));
      return { rooms };
    });

    admin.get<{ Params: { key: string } }>('/rooms/:key/members', async (request, reply) => {
      const data = deps.service.adminRoomMembers(request.params.key);
      if (!data) return hidden(reply);
      return data;
    });

    admin.post<{ Params: { key: string }; Body: { reason?: string } }>('/rooms/:key/close', async (request, reply) => {
      const user = request.adminUser!;
      const reason = (request.body?.reason ?? '').trim();
      await deps.service.adminCloseRoom(request.params.key, reason);
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: 'room.close',
        targetType: 'room',
        targetId: request.params.key,
        payload: { reason: request.body?.reason ?? '' },
      });
      return { ok: true };
    });

    admin.post<{ Params: { key: string }; Body: { text: string; tone?: 'info' | 'warning' } }>('/rooms/:key/announce', async (request) => {
      const body = z.strictObject({
        text: z.string().trim().min(1).max(300),
        tone: z.enum(['info', 'warning']).default('info'),
      }).parse(request.body ?? {});
      deps.service.announceRoom(request.params.key, body.text, body.tone);
      await deps.persistence.admin.addAudit({
        adminUserId: request.adminUser!.id,
        action: 'room.announce',
        targetType: 'room',
        targetId: request.params.key,
        payload: body,
      });
      return { ok: true };
    });

    admin.post<{ Params: { key: string }; Body: { pinned: boolean } }>('/rooms/:key/pin', async (request) => {
      const body = z.strictObject({ pinned: z.boolean() }).parse(request.body ?? {});
      await deps.service.adminSetPinned(request.params.key, body.pinned);
      await deps.persistence.admin.addAudit({
        adminUserId: request.adminUser!.id,
        action: body.pinned ? 'room.pin' : 'room.unpin',
        targetType: 'room',
        targetId: request.params.key,
        payload: body,
      });
      return { ok: true };
    });

    admin.post<{ Body: { enabled: boolean; message?: string } }>('/maintenance', async (request) => {
      const body = z.strictObject({
        enabled: z.boolean(),
        message: z.string().max(200).optional(),
      }).parse(request.body ?? {});
      deps.service.setMaintenance(body.enabled, body.message ?? '');
      await deps.persistence.admin.addAudit({
        adminUserId: request.adminUser!.id,
        action: 'system.maintenance',
        targetType: 'system',
        payload: body,
      });
      return { ok: true, enabled: body.enabled, message: body.message ?? '' };
    });

    admin.post<{
      Params: { key: string };
      Body: { playerId: string; action: 'kick' | 'ban' };
    }>('/rooms/:key/moderate', async (request, reply) => {
      const body = z.strictObject({
        playerId: z.string().min(1),
        action: z.enum(['kick', 'ban']),
      }).parse(request.body ?? {});
      const user = request.adminUser!;
      await deps.service.adminModerate(request.params.key, body.playerId, body.action);
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: `room.${body.action}`,
        targetType: 'room-member',
        targetId: `${request.params.key}:${body.playerId}`,
        payload: {},
      });
      return { ok: true };
    });

    admin.post<{ Body: { text: string; tone?: 'info' | 'warning' } }>('/broadcast', async (request) => {
      const body = z.strictObject({
        text: z.string().trim().min(1).max(300),
        tone: z.enum(['info', 'warning']).default('info'),
      }).parse(request.body ?? {});
      const user = request.adminUser!;
      deps.service.broadcast(body.text, body.tone);
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: 'system.broadcast',
        targetType: 'system',
        targetId: null,
        payload: { text: body.text, tone: body.tone },
      });
      return { ok: true };
    });

    admin.get<{ Querystring: { q?: string; filter?: string } }>('/users', async (request) => {
      const q = (request.query.q ?? '').trim();
      const filter = (['banned', 'plus', 'supporter'].includes(request.query.filter ?? '') ? request.query.filter : 'all') as 'all' | 'banned' | 'plus' | 'supporter';
      return { users: await deps.persistence.admin.searchUsers(q, 30, filter) };
    });

    admin.patch<{ Params: { id: string }; Body: unknown }>('/users/:id/entitlements', async (request) => {
      const body = EntitlementsSchema.parse(request.body ?? {});
      const user = request.adminUser!;
      await deps.persistence.admin.setEntitlements(request.params.id, body);
      invalidateProfile(request.params.id);
      const synced = await reconcileUserCosmetics(request.params.id, {
        users: deps.persistence.users,
        admin: deps.persistence.admin,
        service: deps.service,
      });
      if (synced) {
        void deps.service.updateProfileForUser(synced.id, publicProfile(synced)).catch(() => undefined);
      }
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: 'user.entitlements',
        targetType: 'user',
        targetId: request.params.id,
        payload: body,
      });
      return { ok: true };
    });

    admin.patch<{ Params: { id: string }; Body: { badgeIds: string[] } }>('/users/:id/badges', async (request) => {
      const body = z.strictObject({ badgeIds: z.array(z.string().max(40)).max(30) }).parse(request.body ?? {});
      const user = request.adminUser!;
      await deps.persistence.admin.setBadges(request.params.id, body.badgeIds);
      invalidateProfile(request.params.id);
      const synced = await reconcileUserCosmetics(request.params.id, {
        users: deps.persistence.users,
        admin: deps.persistence.admin,
        service: deps.service,
      });
      if (synced) {
        void deps.service.updateProfileForUser(synced.id, publicProfile(synced)).catch(() => undefined);
      }
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: 'user.badges',
        targetType: 'user',
        targetId: request.params.id,
        payload: body,
      });
      return { ok: true };
    });

    admin.post<{ Params: { id: string }; Body: { banned: boolean; reason?: string } }>('/users/:id/ban', async (request, reply) => {
      const body = z.strictObject({
        banned: z.boolean(),
        reason: z.string().trim().max(200).optional(),
      }).parse(request.body ?? {});
      const user = request.adminUser!;
      const target = await deps.persistence.users.getById(request.params.id);
      if (target && deps.config.adminDiscordIds.includes(target.discordId)) {
        return reply.code(403).send({
          error: { code: 'ERR_ADMIN_IMMUTABLE', message: 'Нельзя забанить администратора' },
        });
      }
      await deps.persistence.admin.setBan(request.params.id, body.banned, body.reason ?? null);
      if (body.banned) {
        await deps.persistence.admin.resetSessions(request.params.id);
        await deps.persistence.sessions.deleteByUserId(request.params.id);
        for (const room of deps.service.adminRooms()) {
          const members = deps.service.adminRoomMembers(room.key)?.members ?? [];
          const member = members.find((entry) => entry.profile?.id === request.params.id);
          if (member) await deps.service.adminModerate(room.key, member.playerId, 'kick').catch(() => undefined);
        }
      }
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: body.banned ? 'user.ban' : 'user.unban',
        targetType: 'user',
        targetId: request.params.id,
        payload: { reason: body.reason ?? '' },
      });
      return { ok: true };
    });

    admin.post<{ Params: { id: string } }>('/users/:id/reset-sessions', async (request) => {
      await deps.persistence.admin.resetSessions(request.params.id);
      await deps.persistence.sessions.deleteByUserId(request.params.id);
      await deps.persistence.admin.addAudit({
        adminUserId: request.adminUser!.id,
        action: 'user.reset_sessions',
        targetType: 'user',
        targetId: request.params.id,
      });
      return { ok: true };
    });

    admin.get<{ Params: { id: string } }>('/users/:id/comments', async (request) => ({
      comments: await deps.persistence.admin.listUserComments(request.params.id, 50),
    }));

    admin.delete<{ Params: { id: string } }>('/comments/:id', async (request) => {
      const user = request.adminUser!;
      await deps.persistence.admin.deleteComment(request.params.id);
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: 'comment.delete',
        targetType: 'comment',
        targetId: request.params.id,
        payload: {},
      });
      return { ok: true };
    });

    admin.get('/badges', async () => ({ badges: await deps.persistence.admin.listBadges() }));
    admin.post<{ Body: unknown }>('/badges', async (request) => {
      const body = BadgeSchema.parse(request.body ?? {});
      const user = request.adminUser!;
      const badge = await deps.persistence.admin.upsertBadge(body);
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: 'badge.create',
        targetType: 'badge',
        targetId: badge.id,
        payload: body,
      });
      return { badge };
    });
    admin.patch<{ Params: { id: string }; Body: unknown }>('/badges/:id', async (request) => {
      const body = BadgeSchema.parse(request.body ?? {});
      const user = request.adminUser!;
      const badge = await deps.persistence.admin.upsertBadge({ ...body, id: request.params.id });
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: 'badge.update',
        targetType: 'badge',
        targetId: badge.id,
        payload: body,
      });
      return { badge };
    });
    admin.delete<{ Params: { id: string } }>('/badges/:id', async (request) => {
      const user = request.adminUser!;
      await deps.persistence.admin.deleteBadge(request.params.id);
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: 'badge.delete',
        targetType: 'badge',
        targetId: request.params.id,
        payload: {},
      });
      return { ok: true };
    });

    admin.get<{ Querystring: { limit?: string; offset?: string; action?: string; targetId?: string; q?: string } }>('/audit', async (request) => {
      const limit = Math.min(100, Math.max(1, Number(request.query.limit) || 50));
      const offset = Math.max(0, Number(request.query.offset) || 0);
      return {
        entries: await deps.persistence.admin.listAudit(
          limit,
          offset,
          request.query.action,
          request.query.targetId,
          request.query.q,
        ),
      };
    });

    admin.get('/cosmetics', async () => ({
      cosmetics: await deps.persistence.admin.listCosmetics(),
    }));

    admin.post<{ Body: unknown }>('/cosmetics', async (request, reply) => {
      const body = z.strictObject({
        slug: z.string().regex(/^[a-z0-9_-]{2,48}$/),
        category: z.enum(['badge', 'title', 'frame', 'banner']),
        label: z.string().min(1).max(60),
        description: z.string().max(300).default(''),
        styleConfig: z.record(z.string(), z.unknown()).default({}),
        assetId: z.string().uuid().nullable().optional(),
        grantMode: z.enum(['all', 'manual', 'rule']).default('all'),
        grantRule: z.string().max(40).nullable().optional(),
        isActive: z.boolean().default(true),
        sortOrder: z.number().int().min(-1000).max(1000).default(0),
      }).parse(request.body ?? {});
      const conflict = (await deps.persistence.admin.listCosmetics()).find((item) => item.slug === body.slug);
      if (conflict) {
        return reply.code(409).send({ error: { code: 'ERR_SLUG_CONFLICT', message: `Slug «${body.slug}» уже занят` } });
      }
      const user = request.adminUser!;
      const cosmetic = await deps.persistence.admin.saveCosmetic(body);
      invalidateCosmeticCatalog();
      await deps.persistence.admin.addAudit({
        adminUserId: user.id, action: 'cosmetic.create', targetType: 'cosmetic', targetId: cosmetic.id, payload: body,
      });
      return { cosmetic };
    });

    admin.patch<{ Params: { id: string }; Body: unknown }>('/cosmetics/:id', async (request, reply) => {
      const body = z.strictObject({
        slug: z.string().regex(/^[a-z0-9_-]{2,48}$/),
        category: z.enum(['badge', 'title', 'frame', 'banner']),
        label: z.string().min(1).max(60),
        description: z.string().max(300).default(''),
        styleConfig: z.record(z.string(), z.unknown()).default({}),
        assetId: z.string().uuid().nullable().optional(),
        grantMode: z.enum(['all', 'manual', 'rule']).default('all'),
        grantRule: z.string().max(40).nullable().optional(),
        isActive: z.boolean().default(true),
        sortOrder: z.number().int().min(-1000).max(1000).default(0),
      }).parse(request.body ?? {});
      const conflict = (await deps.persistence.admin.listCosmetics()).find((item) => item.slug === body.slug && item.id !== request.params.id);
      if (conflict) {
        return reply.code(409).send({ error: { code: 'ERR_SLUG_CONFLICT', message: `Slug «${body.slug}» уже занят` } });
      }
      const user = request.adminUser!;
      const cosmetic = await deps.persistence.admin.saveCosmetic({ ...body, id: request.params.id });
      invalidateCosmeticCatalog();
      invalidateAllProfiles();
      await deps.persistence.admin.addAudit({
        adminUserId: user.id, action: 'cosmetic.update', targetType: 'cosmetic', targetId: cosmetic.id, payload: body,
      });
      return { cosmetic };
    });

    admin.delete<{ Params: { id: string } }>('/cosmetics/:id', async (request) => {
      const user = request.adminUser!;
      await deps.persistence.admin.deleteCosmetic(request.params.id);
      invalidateCosmeticCatalog();
      invalidateAllProfiles();
      await deps.persistence.admin.addAudit({
        adminUserId: user.id, action: 'cosmetic.delete', targetType: 'cosmetic', targetId: request.params.id, payload: {},
      });
      return { ok: true };
    });

    admin.post<{ Body: { mimeType: string; data: string } }>('/assets', { bodyLimit: 1024 * 1024 }, async (request, reply) => {
      const body = z.strictObject({
        mimeType: z.enum(['image/png', 'image/webp', 'image/svg+xml']),
        data: z.string().min(1),
      }).parse(request.body ?? {});
      const raw = Buffer.from(body.data.replace(/^data:[^;]+;base64,/, ''), 'base64');
      if (raw.byteLength > 256 * 1024) {
        return reply.code(413).send({ error: { code: 'ERR_FILE_TOO_LARGE', message: 'Максимум 256 КБ' } });
      }
      const detected = detectImageMime(raw);
      if (!detected || detected !== body.mimeType) {
        return reply.code(415).send({ error: { code: 'ERR_FILE_TYPE', message: 'Содержимое файла не соответствует формату' } });
      }
      let safe: Buffer = raw;
      if (body.mimeType === 'image/svg+xml') {
        safe = sanitizeSvg(raw);
      }
      const user = request.adminUser!;
      const asset = await deps.persistence.admin.uploadAsset(body.mimeType, safe);
      await deps.persistence.admin.addAudit({
        adminUserId: user.id, action: 'asset.upload', targetType: 'asset', targetId: asset.id, payload: { mimeType: body.mimeType, size: safe.byteLength },
      });
      return { asset };
    });

    admin.get('/assets', async () => ({ assets: await deps.persistence.admin.listAssets() }));

    admin.delete<{ Params: { id: string } }>('/assets/:id', async (request, reply) => {
      const result = await deps.persistence.admin.deleteAsset(request.params.id);
      if (!result.ok) {
        return reply.code(409).send({
          error: { code: 'ERR_ASSET_IN_USE', message: `Ассет используется в ${result.inUse} предметах` },
        });
      }
      await deps.persistence.admin.addAudit({
        adminUserId: request.adminUser!.id,
        action: 'asset.delete',
        targetType: 'asset',
        targetId: request.params.id,
      });
      return { ok: true };
    });

    admin.get<{ Params: { id: string } }>('/users/:id/cosmetics', async (request) => ({
      cosmetics: await deps.persistence.admin.listUserCosmetics(request.params.id),
    }));

    admin.post<{ Params: { id: string }; Body: { cosmeticId: string } }>('/users/:id/cosmetics', async (request) => {
      const body = z.strictObject({ cosmeticId: z.string().uuid() }).parse(request.body ?? {});
      const user = request.adminUser!;
      await deps.persistence.admin.grantCosmetic(request.params.id, body.cosmeticId, user.id);
      await deps.persistence.admin.addAudit({
        adminUserId: user.id, action: 'cosmetic.grant', targetType: 'user', targetId: request.params.id, payload: body,
      });
      return { ok: true };
    });

    admin.post<{ Params: { id: string }; Body: { cosmeticIds: string[] } }>('/users/:id/cosmetics/bulk', async (request) => {
      const body = z.strictObject({ cosmeticIds: z.array(z.string().uuid()).min(1).max(50) }).parse(request.body ?? {});
      for (const cosmeticId of [...new Set(body.cosmeticIds)]) {
        await deps.persistence.admin.grantCosmetic(request.params.id, cosmeticId, request.adminUser!.id);
      }
      await deps.persistence.admin.addAudit({
        adminUserId: request.adminUser!.id,
        action: 'cosmetic.bulk_grant_user',
        targetType: 'user',
        targetId: request.params.id,
        payload: body,
      });
      return { ok: true };
    });

    admin.post<{ Params: { id: string }; Body: { discordIds: string[] } }>('/cosmetics/:id/bulk-grant', async (request) => {
      const body = z.strictObject({
        discordIds: z.array(z.string().trim().min(1).max(32)).min(1).max(200),
      }).parse(request.body ?? {});
      const result = await deps.persistence.admin.bulkGrantByDiscordIds(
        request.params.id,
        [...new Set(body.discordIds)],
        request.adminUser!.id,
      );
      await deps.persistence.admin.addAudit({
        adminUserId: request.adminUser!.id,
        action: 'cosmetic.bulk_grant',
        targetType: 'cosmetic',
        targetId: request.params.id,
        payload: { ...body, granted: result.granted, missing: result.missing },
      });
      return result;
    });

    admin.delete<{ Params: { id: string; cosmeticId: string } }>('/users/:id/cosmetics/:cosmeticId', async (request) => {
      const user = request.adminUser!;
      await deps.persistence.admin.revokeCosmetic(request.params.id, request.params.cosmeticId);
      invalidateProfile(request.params.id);
      const synced = await reconcileUserCosmetics(request.params.id, {
        users: deps.persistence.users,
        admin: deps.persistence.admin,
        service: deps.service,
      });
      if (synced) {
        void deps.service.updateProfileForUser(synced.id, publicProfile(synced)).catch(() => undefined);
      }
      await deps.persistence.admin.addAudit({
        adminUserId: user.id, action: 'cosmetic.revoke', targetType: 'user', targetId: request.params.id, payload: { cosmeticId: request.params.cosmeticId },
      });
      return { ok: true };
    });
  }, { prefix: '/api/admin' });
}
