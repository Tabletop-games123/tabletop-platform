/** Локальная очистка чата (/clear) хранится на устройстве. */

export function readClearedSeq(clearStorageKey: string): number {
  try {
    const raw = window.localStorage.getItem(`${clearStorageKey}:clearedSeq`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function writeClearedSeq(clearStorageKey: string, seq: number): void {
  try {
    window.localStorage.setItem(`${clearStorageKey}:clearedSeq`, String(seq));
  } catch {
    // приватный режим/переполнение — очистка остаётся в памяти
  }
}
