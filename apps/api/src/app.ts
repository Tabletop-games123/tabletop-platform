import { existsSync } from 'node:fs';
import path from 'node:path';

import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';

import type { AppConfig } from './config';
import { registerHttpRoutes } from './http/routes';
import type { Persistence } from './persistence';
import type { RoomService } from './rooms/room-service';

export interface AppDeps {
  config: AppConfig;
  service: RoomService;
  persistence: Persistence;
}

export async function createBaseApp(config: AppConfig): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: true,
    bodyLimit: 64 * 1024,
    logger: config.nodeEnv === 'test'
      ? false
      : {
          level: config.nodeEnv === 'production' ? 'info' : 'debug',
          redact: {
            paths: [
              'req.headers.cookie',
              '*.password',
              '*.passwordHash',
              '*.token',
              '*.matchSeed',
              '*.cards',
            ],
            censor: '[redacted]',
          },
        },
  });

  await app.register(cookie);
  await app.register(cors, {
    origin: config.nodeEnv === 'development' ? true : config.webOrigin,
    credentials: true,
  });
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        imgSrc: ["'self'", 'data:'],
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
    max: 300,
    timeWindow: '1 minute',
  });

  return app;
}

export async function installHttp(app: FastifyInstance, deps: AppDeps): Promise<void> {
  registerHttpRoutes(app, deps);

  const webRoot = deps.config.webDist
    ? path.resolve(process.cwd(), deps.config.webDist)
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
      if (request.url.startsWith('/api') || request.url.startsWith('/socket.io')) {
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
