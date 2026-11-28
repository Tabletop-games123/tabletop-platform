export interface RateDecision {
  allowed: boolean;
  retryAfterMs: number;
}

interface Bucket {
  hits: number[];
}

/**
 * Скользящее окно на Map. Подходит для лимитов в одном процессе: запросы,
 * подключения, чат и игровые действия. Не заменяет распределённый лимитер
 * при горизонтальном масштабировании, но не даёт одному клиенту забить процесс.
 */
export class SlidingWindowLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxKeys: number;

  constructor(
    private readonly now: () => number = Date.now,
    maxKeys = 20_000,
  ) {
    this.maxKeys = maxKeys;
  }

  consume(key: string, limit: number, windowMs: number): RateDecision {
    if (limit <= 0 || windowMs <= 0) {
      return { allowed: true, retryAfterMs: 0 };
    }
    const now = this.now();
    const bucket = this.buckets.get(key) ?? { hits: [] };
    const threshold = now - windowMs;
    // Массив ограничен limit: более старые записи не нужны для решения.
    const hits = bucket.hits.filter((hit) => hit > threshold);
    if (hits.length >= limit) {
      const oldest = hits[0] ?? now;
      return {
        allowed: false,
        retryAfterMs: Math.max(1, oldest + windowMs - now),
      };
    }
    hits.push(now);
    bucket.hits = hits;
    this.buckets.set(key, bucket);
    if (this.buckets.size > this.maxKeys) {
      this.sweep(now, windowMs);
    }
    return { allowed: true, retryAfterMs: 0 };
  }

  /** Удаляет пустые/устаревшие ключи. Вызывается лениво при росте Map. */
  private sweep(now: number, windowMs: number): void {
    const threshold = now - windowMs;
    for (const [key, bucket] of this.buckets) {
      if (bucket.hits.length === 0 || bucket.hits[bucket.hits.length - 1]! <= threshold) {
        this.buckets.delete(key);
      }
    }
    // Если всё ещё переполнено (очень много активных ключей), режем самые старые.
    if (this.buckets.size > this.maxKeys) {
      const excess = this.buckets.size - this.maxKeys;
      let removed = 0;
      for (const key of this.buckets.keys()) {
        this.buckets.delete(key);
        removed += 1;
        if (removed >= excess) {
          break;
        }
      }
    }
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  get size(): number {
    return this.buckets.size;
  }
}
