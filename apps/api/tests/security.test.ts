import { describe, expect, it } from 'vitest';

import { RoomCodeSchema, ChatSendSchema } from '@tabletop/shared';

import { SlidingWindowLimiter } from '../src/security/rate-limit';
import { hashIp, normalizeIp, resolveClientIp } from '../src/security/network';
import { isOriginAllowed, isUnsafeMethod } from '../src/security/origin';

describe('SlidingWindowLimiter', () => {
  it('пропускает limit запросов и блокирует следующие', () => {
    let now = 1_000;
    const limiter = new SlidingWindowLimiter(() => now);
    for (let index = 0; index < 3; index += 1) {
      expect(limiter.consume('ip', 3, 1_000).allowed).toBe(true);
    }
    const denied = limiter.consume('ip', 3, 1_000);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterMs).toBeGreaterThan(0);

    now += 1_001;
    expect(limiter.consume('ip', 3, 1_000).allowed).toBe(true);
  });

  it('не смешивает ключи и умеет сбрасывать', () => {
    const limiter = new SlidingWindowLimiter(() => 5_000);
    expect(limiter.consume('a', 1, 1_000).allowed).toBe(true);
    expect(limiter.consume('a', 1, 1_000).allowed).toBe(false);
    expect(limiter.consume('b', 1, 1_000).allowed).toBe(true);
    limiter.reset('a');
    expect(limiter.consume('a', 1, 1_000).allowed).toBe(true);
  });
});

describe('network helpers', () => {
  it('нормализует IPv4, IPv6 и отбрасывает мусор', () => {
    expect(normalizeIp('10.0.0.1')).toBe('10.0.0.1');
    expect(normalizeIp('::ffff:10.0.0.1')).toBe('10.0.0.1');
    expect(normalizeIp('2001:db8::1')).toBe('2001:db8::1');
    expect(normalizeIp('evil, 10.0.0.5')).toBe(undefined);
    expect(normalizeIp('')).toBe(undefined);
  });

  it('игнорирует X-Forwarded-For без trustProxy', () => {
    expect(resolveClientIp('10.0.0.1', '1.2.3.4', false)).toBe('10.0.0.1');
  });

  it('берёт клиентский адрес из доверенной цепочки', () => {
    expect(resolveClientIp('127.0.0.1', '1.2.3.4, 10.0.0.1', true)).toBe('1.2.3.4');
    // Один доверенный прокси: подставленный левый адрес не должен победить.
    expect(resolveClientIp('127.0.0.1', '6.6.6.6, 1.2.3.4', 1)).toBe('1.2.3.4');
  });

  it('хеширует IP необратимо и зависит от секрета', () => {
    const first = hashIp('10.0.0.1', 'secret-a');
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(hashIp('10.0.0.1', 'secret-a')).toBe(first);
    expect(hashIp('10.0.0.1', 'secret-b')).not.toBe(first);
    expect(hashIp(undefined, 'secret-a')).toBe(undefined);
  });
});

describe('валидация пользовательского ввода', () => {
  it('код комнаты отсекает SQL/инъекции и мусор', () => {
    expect(RoomCodeSchema.safeParse("ABC123'; DROP TABLE matches; --").success).toBe(false);
    expect(RoomCodeSchema.safeParse('ABC').success).toBe(false);
    expect(RoomCodeSchema.safeParse('abc123').success).toBe(true);
    expect(RoomCodeSchema.safeParse('official-chill').success).toBe(true);
  });

  it('чат ограничен длиной и не пропускает пустые сообщения', () => {
    expect(ChatSendSchema.safeParse({ text: '' }).success).toBe(false);
    expect(ChatSendSchema.safeParse({ text: 'x'.repeat(101) }).success).toBe(false);
    expect(ChatSendSchema.safeParse({ text: 'x'.repeat(100) }).success).toBe(true);
  });
});

describe('origin guard', () => {
  const allowed = ['https://play.example.com'];

  it('разрешает отсутствие Origin и same-host', () => {
    expect(isOriginAllowed(undefined, 'play.example.com', allowed)).toBe(true);
    expect(isOriginAllowed('http://10.0.0.5:3100', '10.0.0.5:3100', allowed)).toBe(true);
    expect(isOriginAllowed('https://play.example.com', 'other.host', allowed)).toBe(true);
  });

  it('блокирует чужой origin', () => {
    expect(isOriginAllowed('https://evil.example', 'play.example.com', allowed)).toBe(false);
    expect(isOriginAllowed('not a url', 'play.example.com', allowed)).toBe(false);
  });

  it('распознаёт state-changing методы', () => {
    expect(isUnsafeMethod('post')).toBe(true);
    expect(isUnsafeMethod('GET')).toBe(false);
  });
});
