import type {
  DictionaryCheckResult,
  FriendsResponse,
  ProfileCommentsResponse,
  ProfileCommentDTO,
  PublicProfile,
  RoomSummaryDTO,
  SocialUserDTO,
  UpdateProfileInput,
} from '@tabletop/shared';

export class DictionaryOfflineError extends Error {
  constructor(message = 'Сервер проверки словарей сейчас недоступен.') {
    super(message);
    this.name = 'DictionaryOfflineError';
  }
}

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
  gameId?: 'cluekeys' | 'hat';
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

export async function getProfileComments(
  userId: string,
  limit = 20,
  offset = 0,
): Promise<ProfileCommentsResponse> {
  const response = await fetch(
    `/api/profiles/${encodeURIComponent(userId)}/comments?limit=${limit}&offset=${offset}`,
    { credentials: 'include' },
  );
  return parse<ProfileCommentsResponse>(response);
}

export async function createProfileComment(userId: string, content: string): Promise<ProfileCommentDTO> {
  const response = await fetch(`/api/profiles/${encodeURIComponent(userId)}/comments`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  const data = await parse<{ comment: ProfileCommentDTO }>(response);
  return data.comment;
}

export async function deleteProfileComment(userId: string, commentId: string): Promise<void> {
  const response = await fetch(
    `/api/profiles/${encodeURIComponent(userId)}/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE', credentials: 'include' },
  );
  await parse<{ ok: boolean }>(response);
}

export async function getFriends(): Promise<FriendsResponse> {
  const response = await fetch('/api/friends', { credentials: 'include' });
  return parse<FriendsResponse>(response);
}

export async function searchUsers(query: string): Promise<SocialUserDTO[]> {
  const response = await fetch(`/api/users/search?q=${encodeURIComponent(query)}`, {
    credentials: 'include',
  });
  const data = await parse<{ users: SocialUserDTO[] }>(response);
  return data.users;
}

export async function requestFriend(targetUserId: string): Promise<'pending' | 'accepted' | 'already_friends'> {
  const response = await fetch('/api/friends/request', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ targetUserId }),
  });
  const data = await parse<{ status: 'pending' | 'accepted' | 'already_friends' }>(response);
  return data.status;
}

export async function acceptFriend(requestId: string): Promise<void> {
  const response = await fetch(`/api/friends/${encodeURIComponent(requestId)}/accept`, {
    method: 'POST',
    credentials: 'include',
  });
  await parse<{ ok: boolean }>(response);
}

export async function declineFriend(requestId: string): Promise<void> {
  const response = await fetch(`/api/friends/${encodeURIComponent(requestId)}/decline`, {
    method: 'POST',
    credentials: 'include',
  });
  await parse<{ ok: boolean }>(response);
}

export async function removeFriend(friendUserId: string): Promise<void> {
  const response = await fetch(`/api/friends/${encodeURIComponent(friendUserId)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  await parse<{ ok: boolean }>(response);
}

export async function inviteFriend(roomCode: string, targetUserId: string): Promise<void> {
  const response = await fetch(`/api/rooms/${encodeURIComponent(roomCode)}/invite`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ targetUserId, roomCode }),
  });
  await parse<{ ok: boolean }>(response);
}

export function discordLoginUrl(returnTo = window.location.pathname): string {
  return `/api/auth/discord?returnTo=${encodeURIComponent(returnTo)}`;
}


export function guestAvatarUrl(seed: string): string {
  return `/api/avatars/guest/${encodeURIComponent(seed.trim() || 'guest')}.svg`;
}

export async function checkDictionaryWord(word: string): Promise<DictionaryCheckResult> {
  let response: Response;
  try {
    response = await fetch(`/api/dictionary/check?word=${encodeURIComponent(word)}`, {
      credentials: 'include',
    });
  } catch {
    throw new DictionaryOfflineError();
  }

  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new DictionaryOfflineError();
  }

  const data = (await response.json().catch(() => null)) as
    | (Partial<DictionaryCheckResult> & { error?: { code?: string; message?: string } })
    | null;

  if (!response.ok) {
    if (response.status >= 502) {
      throw new DictionaryOfflineError();
    }
    throw new Error(data?.error?.message ?? 'Не удалось проверить слово');
  }

  if (!data || typeof data.isAllowed !== 'boolean' || !data.dictionaries) {
    throw new DictionaryOfflineError();
  }

  return data as DictionaryCheckResult;
}
