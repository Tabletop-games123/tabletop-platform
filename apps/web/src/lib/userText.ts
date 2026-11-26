export const CHAT_MESSAGE_MAX_LENGTH = 100;

export function sanitizeUserText(value: string, maxLength: number): string {
  const normalized = value
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  return Array.from(normalized).slice(0, maxLength).join('').trimEnd();
}
