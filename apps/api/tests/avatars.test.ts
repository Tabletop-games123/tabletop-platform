import { describe, expect, it } from 'vitest';

import { createBaseApp, installHttp } from '../src/app';
import { loadConfig } from '../src/config';
import { memoryPersistence } from '../src/persistence/memory';
import type { RoomService } from '../src/rooms/room-service';

async function makeApp() {
  const config = loadConfig({ NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:3100' });
  const persistence = await memoryPersistence({ sessionTtlSeconds: 3600 });
  const service = { updateProfileForUser: () => undefined } as unknown as RoomService;
  const app = await createBaseApp(config);
  await installHttp(app, { config, persistence, service });
  await app.ready();
  return app;
}

describe('гостевые аватары', () => {
  it('отдаёт кэшируемый детерминированный SVG', async () => {
    const app = await makeApp();
    const first = await app.inject({ method: 'GET', url: '/api/avatars/guest/player-123.svg' });
    const second = await app.inject({ method: 'GET', url: '/api/avatars/guest/player-123.svg' });
    const other = await app.inject({ method: 'GET', url: '/api/avatars/guest/player-456.svg' });

    expect(first.statusCode).toBe(200);
    expect(first.headers['content-type']).toContain('image/svg+xml');
    expect(first.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(first.headers['x-content-type-options']).toBe('nosniff');
    expect(first.body.startsWith('<svg')).toBe(true);
    expect(first.body).toBe(second.body);
    expect(other.body).not.toBe(first.body);
    await app.close();
  });
});
