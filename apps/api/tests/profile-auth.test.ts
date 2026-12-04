import { afterEach, describe, expect, it, vi } from 'vitest';

import { installHttp } from '../src/app';
import { createBaseApp } from '../src/app';
import { loadConfig } from '../src/config';
import { memoryPersistence } from '../src/persistence/memory';
import type { RoomService } from '../src/rooms/room-service';
import { safeReturnTo } from '../src/auth/discord';

function cookieFrom(response: { headers: Record<string, unknown> }, name: string): string | null {
  const raw = response.headers['set-cookie'];
  const values = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const match = values.find((value) => value.startsWith(`${name}=`));
  return match ? match.split(';')[0] ?? null : null;
}

async function makeApp() {
  const config = loadConfig({
    NODE_ENV: 'test',
    WEB_ORIGIN: 'http://localhost:3100',
    DISCORD_CLIENT_ID: 'client-id',
    DISCORD_CLIENT_SECRET: 'client-secret',
    DISCORD_REDIRECT_URI: 'http://localhost:3100/api/auth/discord/callback',
    SESSION_SECRET: 'test-session-secret',
  });
  const persistence = await memoryPersistence({ sessionTtlSeconds: 3600 });
  const updateProfileForUser = vi.fn();
  const service = { updateProfileForUser } as unknown as RoomService;
  const app = await createBaseApp(config);
  await installHttp(app, { config, persistence, service });
  await app.ready();
  return { app, persistence, updateProfileForUser };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Discord OAuth и профиль', () => {
  it('защищает returnTo от open redirect', () => {
    expect(safeReturnTo('/room/ABC123')).toBe('/room/ABC123');
    expect(safeReturnTo('//evil.example')).toBeNull();
    expect(safeReturnTo('https://evil.example')).toBeNull();
    expect(safeReturnTo('/\\evil')).toBeNull();
  });

  it('создаёт state и редиректит в Discord', async () => {
    const { app } = await makeApp();
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/discord?returnTo=%2Froom%2FABC123',
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers.location).toContain('https://discord.com/oauth2/authorize');
    expect(response.headers.location).toContain('scope=identify');
    expect(cookieFrom(response, 'tt_oauth_state')).toBeTruthy();

    const bad = await app.inject({
      method: 'GET',
      url: '/api/auth/discord?returnTo=%2F%2Fevil.example',
    });
    expect(bad.statusCode).toBe(400);
    await app.close();
  });

  it('завершает OAuth, создаёт профиль и обновляет его', async () => {
    const { app, persistence, updateProfileForUser } = await makeApp();
    const start = await app.inject({
      method: 'GET',
      url: '/api/auth/discord?returnTo=%2Froom%2FABC123',
    });
    const state = new URL(String(start.headers.location)).searchParams.get('state');
    const stateCookie = cookieFrom(start, 'tt_oauth_state');
    expect(state).toBeTruthy();
    expect(stateCookie).toBeTruthy();

    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => {
      const href = String(url);
      if (href.includes('/oauth2/token')) {
        return new Response(JSON.stringify({ access_token: 'access-token' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({
        id: 'discord-1',
        username: 'discord_name',
        global_name: 'Игрок',
        avatar: 'hash',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }));

    const callback = await app.inject({
      method: 'GET',
      url: `/api/auth/discord/callback?code=code-1&state=${encodeURIComponent(state ?? '')}`,
      headers: { cookie: stateCookie ?? '' },
    });
    expect(callback.statusCode).toBe(302);
    expect(callback.headers.location).toBe('/room/ABC123');
    const sessionCookie = cookieFrom(callback, 'tt_session');
    expect(sessionCookie).toBeTruthy();

    const me = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { cookie: sessionCookie ?? '' },
    });
    expect(me.statusCode).toBe(200);
    const user = me.json().user;
    expect(user).toMatchObject({
      displayName: 'Игрок',
      avatarUrl: 'https://cdn.discordapp.com/avatars/discord-1/hash.png?size=128',
      cosmetics: { bannerId: 'default', frameId: 'none', titleId: null },
      stats: { gamesPlayed: 0, wins: 0, captainGames: 0, guesserGames: 0 },
    });
    expect(user.id).toBeTruthy();
    expect(await persistence.users.getById(user.id)).toBeTruthy();

    const invalid = await app.inject({
      method: 'PATCH',
      url: '/api/profile',
      headers: { cookie: sessionCookie ?? '', 'content-type': 'application/json' },
      payload: { bannerId: 'not-a-banner' },
    });
    expect(invalid.statusCode).toBe(400);

    const invalidAvatar = await app.inject({
      method: 'PATCH',
      url: '/api/profile',
      headers: { cookie: sessionCookie ?? '', 'content-type': 'application/json' },
      payload: { avatarDataUrl: 'data:text/html;base64,PHNjcmlwdD4=' },
    });
    expect(invalidAvatar.statusCode).toBe(400);

    const invalidName = await app.inject({
      method: 'PATCH',
      url: '/api/profile',
      headers: { cookie: sessionCookie ?? '', 'content-type': 'application/json' },
      payload: { displayName: 'a' },
    });
    expect(invalidName.statusCode).toBe(400);

    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/profile',
      headers: { cookie: sessionCookie ?? '', 'content-type': 'application/json' },
      payload: {
        displayName: 'Новый ник',
        avatarDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        bannerId: 'ocean',
        frameId: 'gold',
        titleId: 'captain',
      },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().profile).toMatchObject({
      displayName: 'Новый ник',
      cosmetics: { bannerId: 'ocean', frameId: 'gold', titleId: 'captain' },
    });
    expect(patch.json().profile.avatarUrl).toMatch(/^\/api\/assets\/[0-9a-f-]+$/i);

    const supporterFrame = await app.inject({
      method: 'PATCH',
      url: '/api/profile',
      headers: { cookie: sessionCookie ?? '', 'content-type': 'application/json' },
      payload: { frameId: 'supporter_gold' },
    });
    expect(supporterFrame.statusCode).toBe(400);
    expect(updateProfileForUser).toHaveBeenCalled();
    await app.close();
  });

  it('сохраняет playerId гостя при OAuth-апгрейде', async () => {
    const { app } = await makeApp();
    const guest = await app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { nickname: 'Гость' },
    });
    const guestCookie = cookieFrom(guest, 'tt_session');
    const guestPlayerId = guest.json().session.playerId;

    const start = await app.inject({
      method: 'GET',
      url: '/api/auth/discord?returnTo=%2Froom%2FABC123',
    });
    const state = new URL(String(start.headers.location)).searchParams.get('state');
    const stateCookie = cookieFrom(start, 'tt_oauth_state');
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => (
      String(url).includes('/oauth2/token')
        ? new Response(JSON.stringify({ access_token: 'token' }), { status: 200 })
        : new Response(JSON.stringify({ id: 'discord-upgrade', username: 'guest_upgrade' }), { status: 200 })
    )));
    const callback = await app.inject({
      method: 'GET',
      url: `/api/auth/discord/callback?code=code&state=${encodeURIComponent(state ?? '')}`,
      headers: { cookie: `${stateCookie}; ${guestCookie}` },
    });
    expect(callback.statusCode).toBe(302);
    const sessionCookie = cookieFrom(callback, 'tt_session');
    const session = await app.inject({
      method: 'GET',
      url: '/api/session/me',
      headers: { cookie: sessionCookie ?? '' },
    });
    expect(session.json().session.playerId).toBe(guestPlayerId);
    await app.close();
  });

  it('отклоняет неверный OAuth state без обмена кода', async () => {
    const { app } = await makeApp();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/discord/callback?code=code-1&state=wrong',
      headers: { cookie: 'tt_oauth_state=wrong.invalid' },
    });
    expect(response.statusCode).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    await app.close();
  });
});
