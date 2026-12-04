import { randomBytes } from 'node:crypto';

export interface SecurityLimits {
  /** Общий лимит HTTP-запросов на IP в минуту. */
  httpPerMinute: number;
  /** Создание гостевых сессий на IP в минуту. */
  sessionCreatePerMinute: number;
  /** Создание комнат на IP в час. */
  roomCreatePerHour: number;
  /** Проверка слов в академических словарях на IP в минуту. */
  dictionaryCheckPerMinute: number;
  /** Просмотр карточек/списка комнат на IP в минуту (защита от перебора кодов). */
  roomLookupPerMinute: number;
  /** Попытки входа в комнату на сокет в минуту. */
  joinPerMinute: number;
  /** Попытки входа с одного IP в минуту (защита от перебора кодов). */
  joinPerIpPerMinute: number;
  /** Максимум одновременных WS-соединений с одного IP. */
  socketsPerIp: number;
  /** Общий лимит WS-событий с одного сокета за 10 секунд. */
  eventsPer10Seconds: number;
  /** Игровые действия одного игрока за 10 секунд. */
  actionsPer10Seconds: number;
  /** Сообщения чата одного игрока в минуту. */
  chatPerMinute: number;
  /** Синхронизация времени: запросов в секунду с сокета. */
  timePingsPerSecond: number;
  /** Максимум команд в очереди одного актора. */
  commandQueue: number;
  /** Максимум одновременно загруженных комнат в памяти. */
  maxRooms: number;
  /** Предел комнат в публичном списке. */
  publicRoomList: number;
}

export interface SecurityConfig {
  /**
   * Доверять ли заголовкам прокси. false по умолчанию: приложение работает
   * напрямую, и подделанный X-Forwarded-For не должен влиять на лимиты и баны.
   * За reverse-proxy задаётся числом доверенных хопов (например, 1).
   */
  trustProxy: boolean | number;
  /** Явный allowlist origin'ов для CORS и проверки CSRF. */
  allowedOrigins: string[];
  /** Секрет для необратимого хеширования IP (баны и лимиты). */
  ipHashSecret: string;
  /** Сколько секунд IP остаётся в «карантине» после бана (0 — выключить). */
  banIpCooldownSeconds: number;
  limits: SecurityLimits;
}

export interface RoomLifecycleConfig {
  /** Пустая комната (0 игроков) выгружается из RAM. */
  emptyUnloadMs: number;
  /** Одиночная комната скрывается из публичного лобби. */
  soloHideMs: number;
  /** Одиночная комната закрывается. */
  soloCloseMs: number;
  /** Лобби с 2+ игроками закрывается. */
  lobbyCloseMs: number;
  /** Застывшая партия закрывается. */
  stuckGameCloseMs: number;
  /** За сколько до закрытия слать idle_warning. */
  idleWarnBeforeMs: number;
  /** Лимит продлений для одиночной комнаты. */
  soloExtendLimit: number;
  /** Через сколько после обрыва освобождать слот (grace для возврата). */
  slotReleaseMs: number;
}

export interface AppConfig {
  host: string;
  port: number;
  webOrigin: string;
  discordClientId: string;
  discordClientSecret: string;
  discordRedirectUri: string;
  sessionSecret: string;
  cookieSecure: boolean;
  sessionCookie: string;
  sessionTtlSeconds: number;
  roomTtlSeconds: number;
  redisUrl: string;
  databaseUrl: string;
  persistence: 'auto' | 'memory' | 'external';
  webDist: string | undefined;
  nodeEnv: 'development' | 'test' | 'production';
  bodyLimitBytes: number;
  /** Максимальный размер входящего WS-сообщения. */
  wsMaxPayloadBytes: number;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';
  logFile: string | undefined;
  security: SecurityConfig;
  lifecycle: RoomLifecycleConfig;
  /** Секрет внутренних эндпоинтов (/internal/*); пусто — эндпоинты выключены. */
  internalSecret: string;
  /** Discord ID администраторов; пусто — админка закрыта для всех. */
  adminDiscordIds: string[];
}

const DEFAULT_SECURITY_LIMITS: SecurityLimits = {
  httpPerMinute: 240,
  sessionCreatePerMinute: 10,
  roomCreatePerHour: 20,
  dictionaryCheckPerMinute: 60,
  roomLookupPerMinute: 60,
  joinPerMinute: 15,
  joinPerIpPerMinute: 60,
  socketsPerIp: 24,
  eventsPer10Seconds: 120,
  actionsPer10Seconds: 40,
  chatPerMinute: 20,
  timePingsPerSecond: 5,
  commandQueue: 64,
  maxRooms: 500,
  publicRoomList: 50,
};

function bool(value: string | undefined): boolean {
  return value === '1' || value === 'true';
}

function int(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function trustProxy(value: string | undefined): boolean | number {
  if (value === undefined || value === '' || value === 'false') {
    return false;
  }
  if (value === 'true') {
    return true;
  }
  const hops = Number(value);
  return Number.isInteger(hops) && hops > 0 ? hops : false;
}

function logLevel(value: string | undefined, fallback: AppConfig['logLevel']): AppConfig['logLevel'] {
  return value === 'fatal'
    || value === 'error'
    || value === 'warn'
    || value === 'info'
    || value === 'debug'
    || value === 'trace'
    || value === 'silent'
    ? value
    : fallback;
}

function origins(webOrigin: string, extra: string | undefined, nodeEnv: AppConfig['nodeEnv']): string[] {
  const list = new Set<string>([webOrigin]);
  for (const item of (extra ?? '').split(',')) {
    const trimmed = item.trim();
    if (trimmed) {
      list.add(trimmed);
    }
  }
  if (nodeEnv !== 'production') {
    list.add('http://localhost:5173');
    list.add('http://localhost:5174');
    list.add('http://localhost:4173');
    list.add('http://127.0.0.1:5173');
    list.add('http://127.0.0.1:5174');
  }
  return [...list];
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = (env.NODE_ENV === 'production'
    ? 'production'
    : env.NODE_ENV === 'test'
      ? 'test'
      : 'development') as AppConfig['nodeEnv'];
  const webOrigin = env.WEB_ORIGIN?.trim() || 'http://localhost:5173';
  const ipHashSecret = env.IP_HASH_SECRET?.trim() || '';
  const sessionSecretEnv = env.SESSION_SECRET?.trim() || '';

  if (nodeEnv === 'production' && !ipHashSecret) {
    console.warn('[security] IP_HASH_SECRET не задан: сгенерирован случайный секрет на время процесса');
  }
  if (nodeEnv === 'production' && !sessionSecretEnv) {
    console.warn('[security] SESSION_SECRET не задан: сгенерирован случайный секрет на время процесса');
  }

  return {
    host: env.HOST?.trim() || '0.0.0.0',
    port: int(env.API_PORT ?? env.PORT, 3001),
    webOrigin,
    discordClientId: env.DISCORD_CLIENT_ID ?? '',
    discordClientSecret: env.DISCORD_CLIENT_SECRET ?? '',
    discordRedirectUri: env.DISCORD_REDIRECT_URI?.trim() || `${webOrigin}/api/auth/discord/callback`,
    sessionSecret: sessionSecretEnv || (nodeEnv === 'production' ? randomBytes(32).toString('hex') : 'tabletop-dev-session-secret'),
    cookieSecure: bool(env.COOKIE_SECURE) || nodeEnv === 'production',
    sessionCookie: env.SESSION_COOKIE ?? 'tt_session',
    sessionTtlSeconds: int(env.SESSION_TTL_SECONDS, 30 * 24 * 60 * 60),
    roomTtlSeconds: int(env.ROOM_TTL_SECONDS, 12 * 60 * 60),
    redisUrl: env.REDIS_URL?.trim() ?? '',
    databaseUrl: env.DATABASE_URL ?? 'postgres://tabletop:tabletop@127.0.0.1:5432/tabletop',
    persistence: env.PERSISTENCE === 'memory'
      ? 'memory'
      : env.PERSISTENCE === 'external'
        ? 'external'
        : 'auto',
    webDist: env.WEB_DIST,
    nodeEnv,
    bodyLimitBytes: int(env.BODY_LIMIT_BYTES, 64 * 1024),
    wsMaxPayloadBytes: int(env.WS_MAX_PAYLOAD_BYTES, 32 * 1024),
    logLevel: logLevel(env.LOG_LEVEL, nodeEnv === 'production' ? 'info' : 'debug'),
    logFile: env.LOG_FILE?.trim() || undefined,
    security: {
      // Render всегда работает за HTTPS reverse-proxy и выставляет RENDER=true.
      trustProxy: trustProxy(env.TRUST_PROXY ?? (env.RENDER ? '1' : undefined)),
      allowedOrigins: origins(webOrigin, env.EXTRA_ORIGINS, nodeEnv),
      ipHashSecret: ipHashSecret || (nodeEnv === 'production' ? randomBytes(32).toString('hex') : 'tabletop-dev-ip-hash-secret'),
      banIpCooldownSeconds: int(env.BAN_IP_COOLDOWN_SECONDS, 15 * 60),
      limits: {
        ...DEFAULT_SECURITY_LIMITS,
        httpPerMinute: int(env.HTTP_RATE_LIMIT_PER_MINUTE, DEFAULT_SECURITY_LIMITS.httpPerMinute),
        sessionCreatePerMinute: int(env.SESSION_CREATE_PER_MINUTE, DEFAULT_SECURITY_LIMITS.sessionCreatePerMinute),
        roomCreatePerHour: int(env.ROOM_CREATE_PER_HOUR, DEFAULT_SECURITY_LIMITS.roomCreatePerHour),
        dictionaryCheckPerMinute: int(env.DICTIONARY_CHECK_PER_MINUTE, DEFAULT_SECURITY_LIMITS.dictionaryCheckPerMinute),
        roomLookupPerMinute: int(env.ROOM_LOOKUP_PER_MINUTE, DEFAULT_SECURITY_LIMITS.roomLookupPerMinute),
        joinPerMinute: int(env.JOIN_PER_MINUTE, DEFAULT_SECURITY_LIMITS.joinPerMinute),
        joinPerIpPerMinute: int(env.JOIN_PER_IP_PER_MINUTE, DEFAULT_SECURITY_LIMITS.joinPerIpPerMinute),
        socketsPerIp: int(env.SOCKETS_PER_IP, DEFAULT_SECURITY_LIMITS.socketsPerIp),
        eventsPer10Seconds: int(env.EVENTS_PER_10S, DEFAULT_SECURITY_LIMITS.eventsPer10Seconds),
        actionsPer10Seconds: int(env.ACTIONS_PER_10S, DEFAULT_SECURITY_LIMITS.actionsPer10Seconds),
        chatPerMinute: int(env.CHAT_PER_MINUTE, DEFAULT_SECURITY_LIMITS.chatPerMinute),
        timePingsPerSecond: int(env.TIME_PINGS_PER_SECOND, DEFAULT_SECURITY_LIMITS.timePingsPerSecond),
        commandQueue: int(env.COMMAND_QUEUE_LIMIT, DEFAULT_SECURITY_LIMITS.commandQueue),
        maxRooms: int(env.MAX_ROOMS, DEFAULT_SECURITY_LIMITS.maxRooms),
        publicRoomList: int(env.PUBLIC_ROOM_LIST_LIMIT, DEFAULT_SECURITY_LIMITS.publicRoomList),
      },
    },
    lifecycle: {
      emptyUnloadMs: int(env.ROOM_EMPTY_UNLOAD_MS, 4 * 60 * 1000),
      soloHideMs: int(env.ROOM_SOLO_HIDE_MS, 5 * 60 * 1000),
      soloCloseMs: int(env.ROOM_SOLO_CLOSE_MS, 13 * 60 * 1000),
      lobbyCloseMs: int(env.ROOM_LOBBY_CLOSE_MS, 25 * 60 * 1000),
      stuckGameCloseMs: int(env.ROOM_STUCK_GAME_CLOSE_MS, 50 * 60 * 1000),
      idleWarnBeforeMs: int(env.ROOM_IDLE_WARN_BEFORE_MS, 2 * 60 * 1000),
      soloExtendLimit: int(env.ROOM_SOLO_EXTEND_LIMIT, 2),
      slotReleaseMs: int(env.ROOM_SLOT_RELEASE_MS, 30_000),
    },
    internalSecret: env.INTERNAL_SECRET ?? '',
    adminDiscordIds: (env.ADMIN_DISCORD_IDS ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  };
}
