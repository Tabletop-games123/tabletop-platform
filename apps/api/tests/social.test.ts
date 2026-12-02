import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBaseApp, installHttp } from '../src/app';
import { loadConfig } from '../src/config';
import { memoryPersistence } from '../src/persistence/memory';
import type { RoomService } from '../src/rooms/room-service';
import { PresenceService } from '../src/social/presence';

async function makeApp() {
  const config = loadConfig({
    NODE_ENV: 'test',
    WEB_ORIGIN: 'http://localhost:3100',
  });
  const persistence = memoryPersistence({ sessionTtlSeconds: 3600 });
  const service = {
    updateProfileForUser: vi.fn(),
    getRoom: vi.fn(async () => ({ roomMeta: { mode: 'casual' } })),
  } as unknown as RoomService;
  const emitted: Array<{ room: string; event: string; payload: unknown }> = [];
  const io = {
    to(room: string) {
      return {
        emit(event: string, payload: unknown) {
          emitted.push({ room, event, payload });
          return true;
        },
      };
    },
  };
  const presence = new PresenceService(persistence.friends, io);
  const app = await createBaseApp(config);
  await installHttp(app, { config, persistence, service, presence });
  await app.ready();
  return { app, persistence, presence, emitted };
}

async function createUser(
  persistence: Awaited<ReturnType<typeof memoryPersistence>>,
  discordId: string,
  displayName: string,
) {
  const user = await persistence.users.upsertDiscord({
    discordId,
    discordUsername: discordId,
    avatarUrl: null,
    displayName,
  });
  const { token } = await persistence.sessions.createAuthenticated({
    userId: user.id,
    nickname: displayName,
  });
  return { user, cookie: `tt_session=${token}` };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('комментарии профиля', () => {
  it('создаёт, отдаёт и удаляет комментарий с проверкой прав', async () => {
    const { app, persistence } = await makeApp();
    const owner = await createUser(persistence, 'owner', 'Владелец');
    const author = await createUser(persistence, 'author', 'Автор');
    const stranger = await createUser(persistence, 'stranger', 'Свидетель');

    const created = await app.inject({
      method: 'POST',
      url: `/api/profiles/${owner.user.id}/comments`,
      headers: { cookie: author.cookie, 'content-type': 'application/json' },
      payload: { content: '  Отличный профиль  ' },
    });
    expect(created.statusCode).toBe(201);
    const comment = created.json().comment;
    expect(comment).toMatchObject({
      profileUserId: owner.user.id,
      content: 'Отличный профиль',
      author: { id: author.user.id, displayName: 'Автор', frameId: 'none' },
    });

    const list = await app.inject({
      method: 'GET',
      url: `/api/profiles/${owner.user.id}/comments?limit=20&offset=0`,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({
      total: 1,
      comments: [{ content: 'Отличный профиль' }],
    });

    const forbidden = await app.inject({
      method: 'DELETE',
      url: `/api/profiles/${owner.user.id}/comments/${comment.id}`,
      headers: { cookie: stranger.cookie },
    });
    expect(forbidden.statusCode).toBe(403);

    const byAuthor = await app.inject({
      method: 'DELETE',
      url: `/api/profiles/${owner.user.id}/comments/${comment.id}`,
      headers: { cookie: author.cookie },
    });
    expect(byAuthor.statusCode).toBe(200);

    const own = await app.inject({
      method: 'POST',
      url: `/api/profiles/${owner.user.id}/comments`,
      headers: { cookie: owner.cookie, 'content-type': 'application/json' },
      payload: { content: 'Комментарий владельца' },
    });
    const byOwner = await app.inject({
      method: 'DELETE',
      url: `/api/profiles/${owner.user.id}/comments/${own.json().comment.id}`,
      headers: { cookie: owner.cookie },
    });
    expect(byOwner.statusCode).toBe(200);
    await app.close();
  });

  it('валидирует длину и ограничивает один комментарий в 10 секунд', async () => {
    const { app, persistence } = await makeApp();
    const owner = await createUser(persistence, 'owner-2', 'Владелец');
    const author = await createUser(persistence, 'author-2', 'Автор');

    const tooLong = await app.inject({
      method: 'POST',
      url: `/api/profiles/${owner.user.id}/comments`,
      headers: { cookie: author.cookie, 'content-type': 'application/json' },
      payload: { content: 'а'.repeat(301) },
    });
    expect(tooLong.statusCode).toBe(400);

    const first = await app.inject({
      method: 'POST',
      url: `/api/profiles/${owner.user.id}/comments`,
      headers: { cookie: author.cookie, 'content-type': 'application/json' },
      payload: { content: 'Первый' },
    });
    expect(first.statusCode).toBe(201);

    const second = await app.inject({
      method: 'POST',
      url: `/api/profiles/${owner.user.id}/comments`,
      headers: { cookie: author.cookie, 'content-type': 'application/json' },
      payload: { content: 'Второй' },
    });
    expect(second.statusCode).toBe(429);
    await app.close();
  });
});

describe('френдлист', () => {
  it('отправляет заявку, принимает её, находит друга и удаляет', async () => {
    const { app, persistence } = await makeApp();
    const left = await createUser(persistence, 'left', 'Лев');
    const right = await createUser(persistence, 'right', 'Прав');

    const request = await app.inject({
      method: 'POST',
      url: '/api/friends/request',
      headers: { cookie: left.cookie, 'content-type': 'application/json' },
      payload: { targetUserId: right.user.id },
    });
    expect(request.statusCode).toBe(200);
    expect(request.json().status).toBe('pending');

    const incoming = await app.inject({
      method: 'GET',
      url: '/api/friends',
      headers: { cookie: right.cookie },
    });
    const requestId = incoming.json().incoming[0].id;
    expect(requestId).toBeTruthy();

    const accept = await app.inject({
      method: 'POST',
      url: `/api/friends/${requestId}/accept`,
      headers: { cookie: right.cookie },
    });
    expect(accept.statusCode).toBe(200);

    const friends = await app.inject({
      method: 'GET',
      url: '/api/friends',
      headers: { cookie: left.cookie },
    });
    expect(friends.json().friends[0]).toMatchObject({
      user: { id: right.user.id, displayName: 'Прав' },
      status: 'offline',
    });

    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/friends/${right.user.id}`,
      headers: { cookie: left.cookie },
    });
    expect(remove.statusCode).toBe(200);
    await app.close();
  });

  it('автоматически принимает встречную заявку и запрещает самодобавление', async () => {
    const { app, persistence } = await makeApp();
    const left = await createUser(persistence, 'left-3', 'Лев');
    const right = await createUser(persistence, 'right-3', 'Прав');

    await app.inject({
      method: 'POST',
      url: '/api/friends/request',
      headers: { cookie: left.cookie, 'content-type': 'application/json' },
      payload: { targetUserId: right.user.id },
    });
    const reverse = await app.inject({
      method: 'POST',
      url: '/api/friends/request',
      headers: { cookie: right.cookie, 'content-type': 'application/json' },
      payload: { targetUserId: left.user.id },
    });
    expect(reverse.json().status).toBe('accepted');

    const self = await app.inject({
      method: 'POST',
      url: '/api/friends/request',
      headers: { cookie: left.cookie, 'content-type': 'application/json' },
      payload: { targetUserId: left.user.id },
    });
    expect(self.statusCode).toBe(400);

    const search = await app.inject({
      method: 'GET',
      url: '/api/users/search?q=Пра',
      headers: { cookie: left.cookie },
    });
    expect(search.json().users[0].id).toBe(right.user.id);
    await app.close();
  });
});

describe('presence и инвайты', () => {
  it('рассылает статус друзьям и доставляет инвайт онлайн-другу', async () => {
    const { persistence, presence, emitted } = await makeApp();
    const left = await createUser(persistence, 'left-presence', 'Лев');
    const right = await createUser(persistence, 'right-presence', 'Прав');
    const request = await persistence.friends.request(left.user.id, right.user.id);
    await persistence.friends.accept(request.record!.id, right.user.id);

    await presence.register(left.user.id, 'socket-left');
    await presence.register(right.user.id, 'socket-right');
    await presence.setRoom(left.user.id, 'socket-left', 'ABC123');

    expect(presence.status(left.user.id)).toEqual({ status: 'in_room', roomCode: 'ABC123' });
    expect(emitted.some((event) => event.event === 'friend:presence' && event.room === 'socket-right')).toBe(true);

    const sent = await presence.invite(left.user.id, right.user.id, {
      fromUser: { id: left.user.id, displayName: 'Лев', avatarUrl: null, frameId: 'none' },
      roomCode: 'ABC123',
      mode: 'casual',
    });
    expect(sent).toBe(true);
    expect(emitted.some((event) => event.event === 'room:invite' && event.room === 'socket-right')).toBe(true);

    await presence.unregister(right.user.id, 'socket-right');
    expect(presence.status(right.user.id).status).toBe('offline');
  });

  it('приглашает друга через HTTP только из комнаты', async () => {
    const { app, persistence, presence, emitted } = await makeApp();
    const left = await createUser(persistence, 'left-http', 'Лев');
    const right = await createUser(persistence, 'right-http', 'Прав');
    const request = await persistence.friends.request(left.user.id, right.user.id);
    await persistence.friends.accept(request.record!.id, right.user.id);
    await presence.register(left.user.id, 'socket-left-http');
    await presence.register(right.user.id, 'socket-right-http');
    await presence.setRoom(left.user.id, 'socket-left-http', 'ABC123');

    const response = await app.inject({
      method: 'POST',
      url: '/api/rooms/ABC123/invite',
      headers: { cookie: left.cookie, 'content-type': 'application/json' },
      payload: { roomCode: 'ABC123', targetUserId: right.user.id },
    });
    expect(response.statusCode).toBe(200);
    expect(emitted.some((event) => event.event === 'room:invite' && event.room === 'socket-right-http')).toBe(true);
    await app.close();
  });
});
