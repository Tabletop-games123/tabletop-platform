import { Server } from 'socket.io';

import { createBaseApp, installHttp } from './app';
import { loadConfig } from './config';
import { codenamesRuntime } from './games/codenames';
import type { GameRuntime } from './games/types';
import { createPersistence, type Persistence } from './persistence';
import { RoomService } from './rooms/room-service';
import { setupSocket } from './socket';

const runtime = codenamesRuntime as unknown as GameRuntime<unknown, unknown>;

function startOutboxWorker(persistence: Persistence): () => void {
  const timer = setInterval(() => {
    void (async () => {
      try {
        const pending = await persistence.outbox.outboxAll();
        for (const [matchId, json] of Object.entries(pending)) {
          try {
            const input = JSON.parse(json);
            await persistence.matches.persistMatchFinish(input);
            await persistence.outbox.outboxDelete(matchId);
          } catch {
            // повторим на следующем тике
          }
        }
      } catch {
        // outbox временно недоступен
      }
    })();
  }, 30_000);
  timer.unref?.();
  return () => clearInterval(timer);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const persistence = await createPersistence(config);
  const app = await createBaseApp(config);

  const io = new Server(app.server, {
    path: '/socket.io',
    serveClient: false,
    cors: {
      origin: config.nodeEnv === 'development' ? true : config.webOrigin,
      credentials: true,
    },
    maxHttpBufferSize: 64 * 1024,
  });

  const service = new RoomService({ runtime, persistence, io });

  await installHttp(app, { config, service, persistence });
  setupSocket(io, service, persistence.sessions, config);
  const stopOutbox = startOutboxWorker(persistence);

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
    { port: config.port, persistence: persistence.mode, webOrigin: config.webOrigin },
    'tabletop api ready',
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
