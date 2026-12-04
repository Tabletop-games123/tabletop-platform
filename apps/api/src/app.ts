import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';

import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';

import type { AppConfig } from './config';
import type { DictionaryService } from './dictionary/service';
import { registerHttpRoutes } from './http/routes';
import { registerAdminRoutes } from './admin/routes';
import type { Persistence } from './persistence';
import type { RoomService } from './rooms/room-service';
import type { PresenceService } from './social/presence';
import { isOriginAllowed, isUnsafeMethod } from './security/origin';

/** Fastify не принимает число хопов, поэтому превращаем его в trust-функцию. */
function fastifyTrustProxy(value: boolean | number): boolean | ((address: string, hop: number) => boolean) {
  if (typeof value === 'number') {
    return (_address, hop) => hop < value;
  }
  return value;
}

export interface AppDeps {
  config: AppConfig;
  service: RoomService;
  persistence: Persistence;
  presence?: PresenceService;
  dictionary?: DictionaryService;
}

function loggerOptions(config: AppConfig) {
  if (config.nodeEnv === 'test') {
    return false;
  }
  const options = {
    level: config.logLevel,
    serializers: {
      // Не пишем сырой IP клиента в логи: для лимитов/банов используется
      // только HMAC-хеш, а reverse-proxy решает задачу эксплуатации.
      req: (request: { method: string; url: string; hostname: string; id: string }) => ({
        method: request.method,
        url: request.url,
        hostname: request.hostname,
        requestId: request.id,
      }),
      res: (reply: { statusCode: number }) => ({ statusCode: reply.statusCode }),
    },
    redact: {
      paths: [
        'req.headers.cookie',
        '*.password',
        '*.passwordHash',
        '*.token',
        '*.matchSeed',
        '*.cards',
        '*.ipHash',
        '*.avatarUrl',
        'req.headers.authorization',
        "res.headers['set-cookie']",
      ],
      censor: '[redacted]',
    },
  };
  if (!config.logFile) {
    return options;
  }
  const logFile = path.resolve(process.cwd(), config.logFile);
  mkdirSync(path.dirname(logFile), { recursive: true });
  const file = createWriteStream(logFile, { flags: 'a' });
  file.on('error', (error) => {
    // Логирование не должно ронять игровой сервер из-за диска или прав.
    process.stderr.write(`[log] file sink failed: ${error.message}\n`);
  });
  // Пишем одновременно в stdout/journal и в файл: journal удобен для
  // эксплуатации, файл — для быстрого разбора без journalctl.
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      process.stdout.write(chunk);
      file.write(chunk, () => callback());
    },
  });
  return {
    ...options,
    stream,
  };
}

export async function createBaseApp(config: AppConfig): Promise<FastifyInstance> {
  const app = Fastify({
    // По умолчанию не доверяем X-Forwarded-For: приложение работает напрямую,
    // а подмена заголовка ломала бы IP-лимиты и анти-обход бана.
    trustProxy: fastifyTrustProxy(config.security.trustProxy),
    bodyLimit: config.bodyLimitBytes,
    logger: loggerOptions(config),
  });

  await app.register(cookie);

  // Origin проверяется и для CORS, и отдельным хуком ниже. В development
  // дополнительно разрешены локальные адреса из config.
  await app.register(cors, {
    origin: (origin, callback) => {
      if (!origin || isOriginAllowed(origin, undefined, config.security.allowedOrigins)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'x-request-id'],
    maxAge: 600,
  });
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        imgSrc: ["'self'", 'data:', 'https://cdn.discordapp.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        // Не форсируем HTTPS: приложение работает и по прямому HTTP (LAN/ZeroTier).
        upgradeInsecureRequests: null,
      },
    },
  });
  await app.register(rateLimit, {
    global: true,
    max: config.security.limits.httpPerMinute,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.ip,
    allowList: (request) => request.url.startsWith('/api/health'),
    errorResponseBuilder: () => ({
      statusCode: 429,
      error: {
        code: 'ERR_RATE_LIMITED',
        message: 'Слишком много запросов, попробуйте позже',
      },
    }),
  });

  // CSRF-защита cookie-based API: state-changing запрос должен приходить
  // с того же origin (или из явного allowlist).
  app.addHook('onRequest', async (request, reply) => {
    if (!isUnsafeMethod(request.method)) {
      return;
    }
    if (isOriginAllowed(request.headers.origin, request.headers.host, config.security.allowedOrigins)) {
      return;
    }
    await reply.code(403).send({
      error: { code: 'ERR_FORBIDDEN', message: 'Запрос с недопустимого origin отклонён' },
    });
  });

  // Ответы API не должны попадать в общий кэш (в них сессия и состояние комнаты),
  // кроме явно кэшируемых статических ассетов/аватаров.
  app.addHook('onSend', async (request, reply, payload) => {
    if (
      request.url.startsWith('/api/')
      && !request.url.startsWith('/api/avatars/')
      && !request.url.startsWith('/api/assets/')
      && !reply.getHeader('cache-control')
    ) {
      void reply.header('cache-control', 'no-store');
    }
    return payload;
  });

  return app;
}

export async function installHttp(app: FastifyInstance, deps: AppDeps): Promise<void> {
  registerHttpRoutes(app, deps);
  registerAdminRoutes(app, deps);

  const webRoot = deps.config.webDist
    ? path.resolve(process.cwd(), deps.config.webDist)
    : deps.config.nodeEnv === 'production'
      ? path.resolve(import.meta.dirname, '../../web/dist')
      : undefined;

  if (webRoot && existsSync(path.join(webRoot, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: webRoot,
      prefix: '/',
      decorateReply: true,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) {
          res.setHeader('Cache-Control', 'no-cache');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    });
    app.setNotFoundHandler((request, reply) => {
      const isBackendPath = request.url.startsWith('/api')
        || request.url.startsWith('/socket.io')
        || request.url.startsWith('/ws');
      if (isBackendPath || (request.method !== 'GET' && request.method !== 'HEAD')) {
        return reply.code(404).send({
          error: { code: 'ERR_NOT_FOUND', message: 'Маршрут не найден' },
        });
      }
      return reply.sendFile('index.html');
    });
    return;
  }

  app.setNotFoundHandler((_request, reply) => reply.code(404).send({
    error: { code: 'ERR_NOT_FOUND', message: 'Маршрут не найден' },
  }));
}
