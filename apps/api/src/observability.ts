import { monitorEventLoopDelay } from 'node:perf_hooks';

const eventLoopDelay = monitorEventLoopDelay({ resolution: 20 });
eventLoopDelay.enable();

const roomClosures = new Map<string, number>();

export const serverMetrics = {
  validationErrors: 0,
  recordValidationError(): void {
    this.validationErrors += 1;
  },
  recordRoomClosure(reason: string): void {
    roomClosures.set(reason, (roomClosures.get(reason) ?? 0) + 1);
  },
  snapshot() {
    return {
      validationErrors: this.validationErrors,
      roomClosures: Object.fromEntries(roomClosures),
      eventLoopLagMs: Number((eventLoopDelay.mean / 1e6).toFixed(2)),
      heapUsedBytes: process.memoryUsage().heapUsed,
      rssBytes: process.memoryUsage().rss,
    };
  },
};

/** Задел под Sentry/GlitchTip: без DSN — no-op, без лишних зависимостей. */
export function initObservability(env: NodeJS.ProcessEnv = process.env): { enabled: boolean } {
  const dsn = env.SENTRY_DSN?.trim();
  if (!dsn) {
    return { enabled: false };
  }
  console.info('[observability] SENTRY_DSN задан: подключите SDK-адаптер при необходимости');
  return { enabled: true };
}
