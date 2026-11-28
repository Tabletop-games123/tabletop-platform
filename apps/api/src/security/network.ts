import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';

/**
 * Нормализует IP из заголовка/сокета. Возвращает только валидный адрес,
 * чтобы мусор в X-Forwarded-For не попадал в ключи лимитов.
 */
export function normalizeIp(value: string | undefined | null): string | undefined {
  if (!value) {
    return undefined;
  }
  const first = value.split(',')[0]?.trim();
  if (!first) {
    return undefined;
  }
  const withoutMapped = first.startsWith('::ffff:') ? first.slice(7) : first;
  return isIP(withoutMapped) ? withoutMapped : undefined;
}

/**
 * Клиентский IP с учётом настройки trustProxy.
 *
 * - false: берём только адрес TCP-соединения, заголовки игнорируются;
 * - число: столько доверенных прокси, клиентский адрес — N-й справа в XFF;
 * - true: доверяем всей цепочке, берём самый левый адрес.
 */
export function resolveClientIp(
  remoteAddress: string | undefined,
  forwardedFor: string | string[] | undefined,
  trustProxy: boolean | number,
): string | undefined {
  const remote = normalizeIp(remoteAddress);
  if (!trustProxy) {
    return remote;
  }

  const raw = Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor;
  const chain = (raw ?? '')
    .split(',')
    .map((part) => normalizeIp(part))
    .filter((part): part is string => Boolean(part));

  if (chain.length === 0) {
    return remote;
  }

  if (typeof trustProxy === 'number') {
    // N доверенных хопов: клиент — N-й адрес с конца цепочки. Так подставленный
    // клиентом левый X-Forwarded-For не становится «клиентом».
    const index = chain.length - trustProxy;
    return (index >= 0 ? chain[index] : chain[0]) ?? remote;
  }

  // trustProxy === true: вся цепочка доверенная, клиент — самый левый адрес.
  return chain[0] ?? remote;
}

/**
 * Необратимый хеш IP для банов и лимитов. Сырой IP не хранится в снапшотах
 * комнат и не пишется в логи.
 */
export function hashIp(ip: string | undefined, secret: string): string | undefined {
  if (!ip) {
    return undefined;
  }
  return createHmac('sha256', secret).update(ip).digest('hex').slice(0, 32);
}
