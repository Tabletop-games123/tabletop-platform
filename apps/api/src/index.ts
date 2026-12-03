import { Server } from 'socket.io';

import { createBaseApp, installHttp } from './app';
import { loadConfig } from './config';
import { codenamesRuntime } from './games/codenames';
import type { GameRuntime } from './games/types';
import { createPersistence } from './persistence';
import { startOutboxWorker } from './persistence/outbox-worker';
import { setupRealtimeGateway } from './realtime/gateway';
import { RoomService } from './rooms/room-service';
import { PresenceService } from './social/presence';
import { initObservability } from './observability';

const runtime = codenamesRuntime as unknown as GameRuntime<unknown, unknown>;

async function main(): Promise<void> {
  const config = loadConfig();
  initObservability(process.env);
  const persistence = await createPersistence(config);
  const app = await createBaseApp(config);

  process.on('unhandledRejection', (reason) => {
    app.log.error({ err: reason }, 'unhandled rejection');
  });
  process.on('uncaughtException', (error) => {
    app.log.fatal({ err: error }, 'uncaught exception');
    process.exit(1);
  });

  const io = new Server(app.server, {
    path: '/socket.io',
    serveClient: false,
    cors: {
      origin: config.security.allowedOrigins,
      credentials: true,
    },
    maxHttpBufferSize: config.wsMaxPayloadBytes,
    connectTimeout: 10_000,
    pingTimeout: 20_000,
    pingInterval: 25_000,
  });

  const service = new RoomService({
    runtime,
    persistence,
    io,
    security: config.security,
    lifecycle: config.lifecycle,
    logger: app.log,
  });
  const presence = new PresenceService(persistence.friends, io);

  await installHttp(app, { config, service, persistence, presence });
  setupRealtimeGateway({ io, service, sessions: persistence.sessions, config, presence });
  const stopOutbox = startOutboxWorker(persistence, app.log);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    app.log.info({ signal }, 'shutting down');
    stopOutbox();
    await io.close();
    await app.close();
    await service.close();
    await persistence.close();
    process.exit(0);
  };

  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ host: config.host, port: config.port });
  app.log.info(
    {
      port: config.port,
      persistence: persistence.mode,
      webOrigin: config.webOrigin,
      logFile: config.logFile ?? null,
    },
    'tabletop api ready',
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
