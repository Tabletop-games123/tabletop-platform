import type { PublicProfile, RoomSummaryDTO, UpdateProfileInput } from '@tabletop/shared';

export interface SessionInfo {
  playerId: string;
  nickname: string;
  avatarUrl?: string | null;
}

async function parse<T>(response: Response): Promise<T> {
  const data = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!response.ok) {
    throw new Error(data.error?.message ?? 'Ошибка запроса');
  }
  return data;
}

export async function getSession(): Promise<SessionInfo | null> {
  const response = await fetch('/api/session/me', { credentials: 'include' });
  const data = await parse<{ session: SessionInfo | null }>(response);
  return data.session;
}

export async function createSession(nickname: string): Promise<SessionInfo> {
  const response = await fetch('/api/session', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nickname }),
  });
  const data = await parse<{ session: SessionInfo }>(response);
  return data.session;
}

export async function createRoom(input: {
  mode?: 'casual' | 'advanced';
  privacy?: 'public' | 'unlisted' | 'private';
} = {}): Promise<{ code: string; gameId: string; url: string }> {
  const response = await fetch('/api/rooms', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parse<{ room: { code: string; gameId: string; url: string } }>(response);
  return data.room;
}

export async function listRooms(): Promise<RoomSummaryDTO[]> {
  const response = await fetch('/api/rooms', { credentials: 'include' });
  const data = await parse<{ rooms: RoomSummaryDTO[] }>(response);
  return data.rooms;
}

export async function getRoomSummary(code: string): Promise<RoomSummaryDTO> {
  const response = await fetch(`/api/rooms/${encodeURIComponent(code)}`, { credentials: 'include' });
  const data = await parse<{ room: RoomSummaryDTO }>(response);
  return data.room;
}


export async function getAuthUser(): Promise<PublicProfile | null> {
  const response = await fetch('/api/auth/me', { credentials: 'include' });
  const data = await parse<{ user: PublicProfile | null }>(response);
  return data.user;
}

export async function getPublicProfile(id: string): Promise<PublicProfile> {
  const response = await fetch(`/api/profiles/${encodeURIComponent(id)}`, { credentials: 'include' });
  const data = await parse<{ profile: PublicProfile }>(response);
  return data.profile;
}

export async function patchProfile(input: UpdateProfileInput): Promise<PublicProfile> {
  const response = await fetch('/api/profile', {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parse<{ profile: PublicProfile }>(response);
  return data.profile;
}

export async function logoutAccount(): Promise<void> {
  const response = await fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
  });
  await parse<{ ok: boolean }>(response);
}

export function discordLoginUrl(returnTo = window.location.pathname): string {
  return `/api/auth/discord?returnTo=${encodeURIComponent(returnTo)}`;
}


export function guestAvatarUrl(seed: string): string {
  return `/api/avatars/guest/${encodeURIComponent(seed.trim() || 'guest')}.svg`;
}
