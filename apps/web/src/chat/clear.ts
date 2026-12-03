/** Локальная очистка чата (/clear) хранится на устройстве. */

const CLEAR_KEY_PREFIX = 'tt-chat:';
const CLEAR_KEY_SUFFIX = ':clearedSeq';
const MAX_CLEAR_KEYS = 20;

function pruneOldClearKeys(): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(CLEAR_KEY_PREFIX) && key.endsWith(CLEAR_KEY_SUFFIX)) {
        keys.push(key);
      }
    }
    if (keys.length <= MAX_CLEAR_KEYS) {
      return;
    }
    for (const key of keys.slice(0, keys.length - MAX_CLEAR_KEYS)) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // игнорируем ограничения storage
  }
}

export function readClearedSeq(clearStorageKey: string): number {
  try {
    const raw = window.localStorage.getItem(`${clearStorageKey}${CLEAR_KEY_SUFFIX}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function writeClearedSeq(clearStorageKey: string, seq: number): void {
  try {
    window.localStorage.setItem(`${clearStorageKey}${CLEAR_KEY_SUFFIX}`, String(seq));
    pruneOldClearKeys();
  } catch {
    // приватный режим/переполнение — очистка остаётся в памяти
  }
}
