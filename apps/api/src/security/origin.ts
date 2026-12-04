const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function isUnsafeMethod(method: string): boolean {
  return UNSAFE_METHODS.has(method.toUpperCase());
}

function parseOrigin(origin: string): URL | null {
  try {
    return new URL(origin);
  } catch {
    return null;
  }
}

/**
 * Проверка Origin для cookie-based запросов и WebSocket-хендшейка.
 *
 * Отсутствие Origin допустимо: так приходят не-браузерные клиенты (curl, health
 * checks, серверные интеграции), они не могут использовать чужую cookie.
 * Браузерный cross-site запрос всегда содержит Origin.
 *
 * Same-host проверка закрывает доступ по прямому IP/LAN/ZeroTier, где Origin
 * совпадает с Host запроса, но может отличаться от WEB_ORIGIN.
 */
export function isOriginAllowed(
  origin: string | undefined,
  host: string | undefined,
  allowedOrigins: readonly string[],
): boolean {
  if (!origin) {
    return true;
  }
  const parsed = parseOrigin(origin);
  if (!parsed) {
    return false;
  }
  if (host) {
    const hostValue = host.toLowerCase();
    const defaultPort = parsed.protocol === 'https:' ? ':443' : parsed.protocol === 'http:' ? ':80' : '';
    const normalizedHost = defaultPort && hostValue.endsWith(defaultPort)
      ? hostValue.slice(0, -defaultPort.length)
      : hostValue;
    if (parsed.host.toLowerCase() === normalizedHost) {
      return true;
    }
  }
  return allowedOrigins.some((allowed) => {
    const normalized = parseOrigin(allowed);
    return normalized ? normalized.origin === parsed.origin : allowed === origin;
  });
}
