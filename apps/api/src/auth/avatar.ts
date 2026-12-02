import { createHmac } from 'node:crypto';

/**
 * Публичный, но необратимый seed аватара гостя. Сырой IP и его защищённый
 * HMAC не покидают сервер: в URL попадает только отдельный производный ключ.
 */
export function guestAvatarSeed(
  ipHash: string | undefined,
  secret: string,
  fallback: string,
): string {
  const material = ipHash ? `ip:${ipHash}` : `player:${fallback}`;
  return createHmac('sha256', secret)
    .update(`guest-avatar:${material}`)
    .digest('base64url')
    .slice(0, 22);
}

export function guestAvatarUrl(seed: string): string {
  return `/api/avatars/guest/${encodeURIComponent(seed)}.svg`;
}

export interface AvatarSession {
  avatarUrl?: string | null;
  userId?: string | null;
  ipHash?: string;
  playerId: string;
}

/** Аватар сессии: аккаунту он не нужен, гостю — стабилен по IP. */
export function sessionAvatarUrl(session: AvatarSession, secret: string): string | null {
  if (session.userId) {
    return null;
  }
  return session.avatarUrl
    ?? guestAvatarUrl(guestAvatarSeed(session.ipHash, secret, session.playerId));
}
