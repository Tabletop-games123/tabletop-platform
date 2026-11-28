import type { Persistence } from './memory';

interface RetryState {
  attempts: number;
  nextAt: number;
}

const BASE_DELAY_MS = 15_000;
const MAX_DELAY_MS = 15 * 60_000;

/**
 * Досылка завершённых матчей из outbox, если PostgreSQL был недоступен.
 * Экспоненциальный backoff с потолком, чтобы не молотить БД при сбое.
 */
export function startOutboxWorker(
  persistence: Persistence,
  log: { warn: (data: unknown, message: string) => void } = console,
  intervalMs = 15_000,
): () => void {
  const retries = new Map<string, RetryState>();

  const tick = async (): Promise<void> => {
    const pending = await persistence.outbox.outboxAll();
    const now = Date.now();
    for (const [matchId, json] of Object.entries(pending)) {
      const state = retries.get(matchId);
      if (state && state.nextAt > now) {
        continue;
      }
      try {
        const input = JSON.parse(json) as {
          actions?: unknown[];
          initialSnapshot?: unknown;
          seed?: number;
          mode?: string;
          roomCode?: string;
          [key: string]: unknown;
        };
        // Восстанавливаем replay-лог, если запись в outbox попала без него.
        if (Array.isArray(input.actions) && input.actions.length === 0 && input.roomCode) {
          input.actions = await persistence.actions.readActions(input.roomCode);
        }
        if (!input.initialSnapshot && input.seed !== undefined) {
          input.initialSnapshot = { seed: input.seed, mode: input.mode };
        }
        await persistence.matches.persistMatchFinish(input as never);
        await persistence.outbox.outboxDelete(matchId);
        retries.delete(matchId);
      } catch (error) {
        const attempts = (state?.attempts ?? 0) + 1;
        const delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.min(attempts - 1, 6));
        retries.set(matchId, { attempts, nextAt: now + delay });
        log.warn(
          { matchId, attempts, retryInMs: delay, error: error instanceof Error ? error.message : error },
          'не удалось записать завершённый матч, повтор позже',
        );
      }
    }
  };

  const timer = setInterval(() => {
    void tick().catch((error) => {
      log.warn({ error: error instanceof Error ? error.message : error }, 'outbox worker: тик не выполнен');
    });
  }, intervalMs);
  timer.unref?.();

  return () => clearInterval(timer);
}
