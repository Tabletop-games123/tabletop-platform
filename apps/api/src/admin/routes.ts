import { z } from 'zod';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';

import type { AppConfig } from '../config';
import type { Persistence } from '../persistence';
import type { RoomService } from '../rooms/room-service';
import type { UserRecord } from '../users/types';
import { readCookie } from '../auth/session';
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

function bearerTokenOf(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header) return null;
  const [scheme, value] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && value ? value : null;
}

function sessionTokenOf(request: FastifyRequest, config: AppConfig): string | null {
  return bearerTokenOf(request) ?? request.cookies[config.sessionCookie] ?? null;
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
      await deps.service.adminCloseRoom(request.params.key);
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: 'room.close',
        targetType: 'room',
        targetId: request.params.key,
        payload: { reason: request.body?.reason ?? '' },
      });
      return { ok: true };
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
        action: 'broadcast.send',
        targetType: 'system',
        targetId: null,
        payload: { text: body.text, tone: body.tone },
      });
      return { ok: true };
    });

    admin.get<{ Querystring: { q?: string } }>('/users', async (request) => {
      const q = (request.query.q ?? '').trim();
      return { users: q ? await deps.persistence.admin.searchUsers(q, 30) : [] };
    });

    admin.patch<{ Params: { id: string }; Body: unknown }>('/users/:id/entitlements', async (request) => {
      const body = EntitlementsSchema.parse(request.body ?? {});
      const user = request.adminUser!;
      await deps.persistence.admin.setEntitlements(request.params.id, body);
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
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: 'user.badges',
        targetType: 'user',
        targetId: request.params.id,
        payload: body,
      });
      return { ok: true };
    });

    admin.post<{ Params: { id: string }; Body: { banned: boolean; reason?: string } }>('/users/:id/ban', async (request) => {
      const body = z.strictObject({
        banned: z.boolean(),
        reason: z.string().trim().max(200).optional(),
      }).parse(request.body ?? {});
      const user = request.adminUser!;
      await deps.persistence.admin.setBan(request.params.id, body.banned, body.reason ?? null);
      await deps.persistence.admin.addAudit({
        adminUserId: user.id,
        action: body.banned ? 'user.ban' : 'user.unban',
        targetType: 'user',
        targetId: request.params.id,
        payload: { reason: body.reason ?? '' },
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

    admin.get<{ Querystring: { limit?: string; offset?: string } }>('/audit', async (request) => {
      const limit = Math.min(100, Math.max(1, Number(request.query.limit) || 50));
      const offset = Math.max(0, Number(request.query.offset) || 0);
      return { entries: await deps.persistence.admin.listAudit(limit, offset) };
    });
  }, { prefix: '/api/admin' });
}
