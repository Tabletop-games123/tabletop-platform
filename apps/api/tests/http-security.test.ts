import { describe, expect, it } from 'vitest';

import { createBaseApp } from '../src/app';
import { loadConfig } from '../src/config';

async function makeApp(overrides: { httpPerMinute?: number; allowedOrigins?: string[] } = {}) {
  const config = loadConfig({
    NODE_ENV: 'test',
    WEB_ORIGIN: 'https://play.example.com',
  });
  if (overrides.httpPerMinute !== undefined) {
    config.security.limits.httpPerMinute = overrides.httpPerMinute;
  }
  if (overrides.allowedOrigins) {
    config.security.allowedOrigins = overrides.allowedOrigins;
  }
  const app = await createBaseApp(config);
  app.post('/api/echo', async () => ({ ok: true }));
  app.get('/api/echo', async () => ({ ok: true }));
  await app.ready();
  return app;
}

describe('HTTP-граница', () => {
  it('отклоняет state-changing запрос с чужого origin', async () => {
    const app = await makeApp();
    const response = await app.inject({
      method: 'POST',
      url: '/api/echo',
      headers: { origin: 'https://evil.example' },
      payload: {},
    });
    expect(response.statusCode).toBe(403);
    expect(response.json().error.code).toBe('ERR_FORBIDDEN');
    await app.close();
  });

  it('пропускает same-host и не-браузерные запросы', async () => {
    const app = await makeApp();
    const sameHost = await app.inject({
      method: 'POST',
      url: '/api/echo',
      headers: { origin: 'http://localhost:80', host: 'localhost:80' },
      payload: {},
    });
    expect(sameHost.statusCode).toBe(200);

    const noOrigin = await app.inject({ method: 'POST', url: '/api/echo', payload: {} });
    expect(noOrigin.statusCode).toBe(200);
    await app.close();
  });

  it('возвращает 429 и машинный код при превышении лимита', async () => {
    const app = await makeApp({ httpPerMinute: 2 });
    expect((await app.inject({ method: 'GET', url: '/api/echo' })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/echo' })).statusCode).toBe(200);
    const limited = await app.inject({ method: 'GET', url: '/api/echo' });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().error.code).toBe('ERR_RATE_LIMITED');
    await app.close();
  });

  it('не кэширует ответы API', async () => {
    const app = await makeApp();
    const response = await app.inject({ method: 'GET', url: '/api/echo' });
    expect(response.headers['cache-control']).toBe('no-store');
    await app.close();
  });
});
