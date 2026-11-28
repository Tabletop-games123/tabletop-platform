export interface AppConfig {
  host: string;
  port: number;
  webOrigin: string;
  cookieSecure: boolean;
  sessionCookie: string;
  sessionTtlSeconds: number;
  roomTtlSeconds: number;
  redisUrl: string;
  databaseUrl: string;
  persistence: 'auto' | 'memory' | 'external';
  webDist: string | undefined;
  nodeEnv: 'development' | 'test' | 'production';
}

function bool(value: string | undefined): boolean {
  return value === '1' || value === 'true';
}

function int(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = (env.NODE_ENV === 'production'
    ? 'production'
    : env.NODE_ENV === 'test'
      ? 'test'
      : 'development') as AppConfig['nodeEnv'];

  return {
    host: env.HOST ?? '0.0.0.0',
    port: int(env.API_PORT ?? env.PORT, 3001),
    webOrigin: env.WEB_ORIGIN ?? 'http://localhost:5174',
    cookieSecure: bool(env.COOKIE_SECURE) || nodeEnv === 'production',
    sessionCookie: env.SESSION_COOKIE ?? 'tt_session',
    sessionTtlSeconds: int(env.SESSION_TTL_SECONDS, 30 * 24 * 60 * 60),
    roomTtlSeconds: int(env.ROOM_TTL_SECONDS, 12 * 60 * 60),
    redisUrl: env.REDIS_URL ?? 'redis://127.0.0.1:6379',
    databaseUrl: env.DATABASE_URL ?? 'postgres://tabletop:tabletop@127.0.0.1:5432/tabletop',
    persistence: env.PERSISTENCE === 'memory'
      ? 'memory'
      : env.PERSISTENCE === 'external'
        ? 'external'
        : 'auto',
    webDist: env.WEB_DIST,
    nodeEnv,
  };
}
