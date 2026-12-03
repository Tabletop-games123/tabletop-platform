import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import { Server } from 'socket.io';
import { io as clientIo, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { GameRuntime } from '../src/games/types';
import { codenamesRuntime } from '../src/games/codenames';
import { createBaseApp } from '../src/app';
import { loadConfig } from '../src/config';
import { memoryPersistence, type Persistence } from '../src/persistence';
import { setupRealtimeGateway } from '../src/realtime/gateway';
import { hashIp } from '../src/security/network';
import { RoomService } from '../src/rooms/room-service';
import { DEFAULT_TIMER_CONFIG } from '@tabletop/shared';

const runtime = codenamesRuntime as unknown as GameRuntime<unknown, unknown>;
const clients: ClientSocket[] = [];

interface Harness {
  port: number;
  service: RoomService;
  persistence: Persistence;
  close: () => Promise<void>;
  connect: (token: string, ip: string, origin?: string) => Promise<ClientSocket>;
  session: (nickname: string, ip: string) => Promise<{ token: string; playerId: string }>;
}

async function startHarness(): Promise<Harness> {
  const config = loadConfig({ NODE_ENV: 'test', WEB_ORIGIN: 'http://localhost:5174' });
  config.security.banIpCooldownSeconds = 60;
  // В тесте все соединения идут с 127.0.0.1; эмулируем разные IP через
  // доверенный прокси-заголовок, как это было бы за Caddy.
  config.security.trustProxy = 1;
  const app = await createBaseApp(config);
  const io = new Server(app.server, {
    path: '/socket.io',
    serveClient: false,
    cors: { origin: config.security.allowedOrigins, credentials: true },
  });
  const persistence = memoryPersistence({ sessionTtlSeconds: 300 });
  const service = new RoomService({
    runtime,
    persistence,
    io,
    security: config.security,
    lifecycle: config.lifecycle,
  });
  setupRealtimeGateway({ io, service, sessions: persistence.sessions, config });

  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as AddressInfo;

  const session = async (nickname: string, ip: string) => {
    const ipHash = hashIp(ip, config.security.ipHashSecret);
    const created = await persistence.sessions.create(nickname, ipHash);
    return { token: created.token, playerId: created.session.playerId };
  };

  const connect = (token: string, ip: string, origin?: string) => new Promise<ClientSocket>((resolve, reject) => {
    const socket = clientIo(`http://127.0.0.1:${port}`, {
      path: '/socket.io',
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      extraHeaders: {
        Cookie: `${config.sessionCookie}=${token}`,
        Origin: origin ?? `http://127.0.0.1:${port}`,
        'X-Forwarded-For': ip,
      },
    });
    clients.push(socket);
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', (error) => reject(error));
  });

  return {
    port,
    service,
    persistence,
    session,
    connect,
    async close() {
      for (const socket of clients.splice(0)) {
        socket.close();
      }
      await io.close();
      await app.close();
      await service.close();
      await persistence.close();
    },
  };
}

function emitAck<T>(socket: ClientSocket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event}: timeout`)), 3_000);
    socket.emit(event, payload, (response: T) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

describe('WebSocket-граница', () => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await startHarness();
  });

  afterEach(async () => {
    await harness.close();
  });

  it('блокирует handshake с чужого origin', async () => {
    const host = await harness.session('Хост', '10.0.0.1');
    await expect(harness.connect(host.token, '10.0.0.1', 'http://evil.example')).rejects.toThrow();
  });

  it('не пускает забаненного с новым playerId на тот же IP и не даёт подслушивать', async () => {
    const host = await harness.session('Хост', '10.0.0.1');
    const guest = await harness.session('Гость', '10.0.0.2');

    const actor = await harness.service.createRoom(
      { playerId: host.playerId, nickname: 'Хост' },
      { mode: 'casual', timerConfig: DEFAULT_TIMER_CONFIG, privacy: 'unlisted' },
    );
    const code = actor.code;

    const hostSocket = await harness.connect(host.token, '10.0.0.1');
    expect(await emitAck(hostSocket, 'room:join', { code })).toMatchObject({ ok: true });

    const guestSocket = await harness.connect(guest.token, '10.0.0.2');
    expect(await emitAck(guestSocket, 'room:join', { code })).toMatchObject({ ok: true });

    const kicked = new Promise<string>((resolve) => {
      guestSocket.once('system:error', (error: { code: string }) => resolve(error.code));
    });

    const banAck = await emitAck<{ status: string }>(hostSocket, 'room:host_action', {
      protocolVersion: 1,
      commandId: randomUUID(),
      roomCode: code,
      payload: { action: 'ban', targetPlayerId: guest.playerId },
    });
    expect(banAck.status).toBe('accepted');
    expect(await kicked).toBe('ERR_BANNED');

    // Инкогнито: новая сессия и playerId, но тот же IP.
    const incognito = await harness.session('Инкогнито', '10.0.0.2');
    const incognitoSocket = await harness.connect(incognito.token, '10.0.0.2');
    const joinResult = await emitAck<{ ok: boolean; code?: string }>(incognitoSocket, 'room:join', { code });
    expect(joinResult).toMatchObject({ ok: false, code: 'ERR_BANNED' });

    // Забаненный не должен получать broadcast комнаты, даже оставшись подключённым.
    const leaked: unknown[] = [];
    incognitoSocket.on('chat:message', (message: unknown) => leaked.push(message));
    const chatAck = await emitAck<{ ok: boolean }>(hostSocket, 'chat:send', { text: 'секретное сообщение' });
    expect(chatAck.ok).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(leaked).toHaveLength(0);
  });

  it('не пропускает чужие member/host-действия через WS', async () => {
    const host = await harness.session('Хост', '10.0.0.1');
    const guest = await harness.session('Гость', '10.0.0.2');
    const actor = await harness.service.createRoom(
      { playerId: host.playerId, nickname: 'Хост' },
      { mode: 'casual', timerConfig: DEFAULT_TIMER_CONFIG, privacy: 'unlisted' },
    );
    const hostSocket = await harness.connect(host.token, '10.0.0.1');
    const guestSocket = await harness.connect(guest.token, '10.0.0.2');
    await emitAck(hostSocket, 'room:join', { code: actor.code });
    await emitAck(guestSocket, 'room:join', { code: actor.code });

    const base = {
      protocolVersion: 1,
      roomCode: actor.code,
    };
    const seatAck = await emitAck<{ status: string; errorCode?: string }>(guestSocket, 'room:seat_change', {
      ...base,
      commandId: randomUUID(),
      payload: { action: 'set_role', targetPlayerId: host.playerId, role: 'operative' },
    });
    const renameAck = await emitAck<{ status: string; errorCode?: string }>(guestSocket, 'room:member_update', {
      ...base,
      commandId: randomUUID(),
      payload: { action: 'rename', targetPlayerId: host.playerId, name: 'Чужой' },
    });
    const hostAck = await emitAck<{ status: string; errorCode?: string }>(guestSocket, 'room:host_action', {
      ...base,
      commandId: randomUUID(),
      payload: { action: 'kick', targetPlayerId: host.playerId },
    });
    const hostRenameAck = await emitAck<{ status: string; errorCode?: string }>(hostSocket, 'room:member_update', {
      ...base,
      commandId: randomUUID(),
      payload: { action: 'rename', targetPlayerId: guest.playerId, name: 'Чужой' },
    });

    expect(seatAck).toMatchObject({ status: 'rejected', errorCode: 'ERR_FORBIDDEN' });
    expect(renameAck).toMatchObject({ status: 'rejected', errorCode: 'ERR_FORBIDDEN' });
    expect(hostAck).toMatchObject({ status: 'rejected', errorCode: 'ERR_FORBIDDEN' });
    expect(hostRenameAck).toMatchObject({ status: 'rejected', errorCode: 'ERR_FORBIDDEN' });
  });

  it('не позволяет отправить команду в чужую комнату', async () => {
    const host = await harness.session('Хост', '10.0.0.1');
    const actor = await harness.service.createRoom(
      { playerId: host.playerId, nickname: 'Хост' },
      { mode: 'casual', timerConfig: DEFAULT_TIMER_CONFIG, privacy: 'unlisted' },
    );
    const socket = await harness.connect(host.token, '10.0.0.1');
    expect(await emitAck(socket, 'room:join', { code: actor.code })).toMatchObject({ ok: true });

    const ack = await emitAck<{ status: string; errorCode?: string }>(socket, 'room:seat_change', {
      protocolVersion: 1,
      commandId: randomUUID(),
      roomCode: 'ZZZZZZ',
      payload: { action: 'set_role', targetPlayerId: host.playerId, role: 'captain' },
    });
    expect(ack.status).toBe('rejected');
    expect(ack.errorCode).toBe('ERR_NOT_IN_ROOM');
  });
});
