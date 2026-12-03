import type {
  FriendsResponse,
  ProfileCommentsResponse,
  PublicProfile,
  RoomSummaryDTO,
} from '@tabletop/shared';

import { getFriends, getProfileComments, getPublicProfile, listRooms } from './api';

const TTL_MS = 90_000;

interface Entry<T> {
  value: T;
  expiresAt: number;
}

class TtlCache<T> {
  private readonly store = new Map<string, Entry<T>>();

  get(key: string): T | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value;
  }

  set(key: string, value: T): void {
    this.store.set(key, { value, expiresAt: Date.now() + TTL_MS });
  }

  delete(key: string): void {
    this.store.delete(key);
  }
}

const profileCache = new TtlCache<PublicProfile>();
const commentsCache = new TtlCache<ProfileCommentsResponse>();
const friendsCache = new TtlCache<FriendsResponse>();
const roomsCache = new TtlCache<RoomSummaryDTO[]>();

const inFlightProfiles = new Map<string, Promise<PublicProfile>>();
const inFlightComments = new Map<string, Promise<ProfileCommentsResponse>>();

export function peekPublicProfile(id: string): PublicProfile | undefined {
  return profileCache.get(id);
}

export function peekProfileComments(userId: string): ProfileCommentsResponse | undefined {
  return commentsCache.get(userId);
}

export function peekFriends(): FriendsResponse | undefined {
  return friendsCache.get('me');
}

export function peekRooms(): RoomSummaryDTO[] | undefined {
  return roomsCache.get('public');
}

export async function cachedPublicProfile(id: string): Promise<PublicProfile> {
  const cached = profileCache.get(id);
  if (cached) return cached;
  const pending = inFlightProfiles.get(id);
  if (pending) return pending;
  const request = getPublicProfile(id)
    .then((profile) => {
      profileCache.set(id, profile);
      return profile;
    })
    .finally(() => inFlightProfiles.delete(id));
  inFlightProfiles.set(id, request);
  return request;
}

/** Кэшируем только первую страницу комментариев — этого достаточно для модалки. */
export async function cachedProfileComments(userId: string): Promise<ProfileCommentsResponse> {
  const cached = commentsCache.get(userId);
  if (cached) return cached;
  const pending = inFlightComments.get(userId);
  if (pending) return pending;
  const request = getProfileComments(userId, 20, 0)
    .then((page) => {
      commentsCache.set(userId, page);
      return page;
    })
    .finally(() => inFlightComments.delete(userId));
  inFlightComments.set(userId, request);
  return request;
}

export async function cachedFriends(): Promise<FriendsResponse> {
  const cached = friendsCache.get('me');
  if (cached) return cached;
  const friends = await getFriends();
  friendsCache.set('me', friends);
  return friends;
}

export function storeFriends(friends: FriendsResponse): void {
  friendsCache.set('me', friends);
}

export async function cachedRooms(): Promise<RoomSummaryDTO[]> {
  const cached = roomsCache.get('public');
  if (cached) return cached;
  const rooms = await listRooms();
  roomsCache.set('public', rooms);
  return rooms;
}

export function invalidateProfileCache(id: string): void {
  profileCache.delete(id);
}

export function invalidateCommentsCache(userId: string): void {
  commentsCache.delete(userId);
}

export function invalidateFriendsCache(): void {
  friendsCache.delete('me');
}

export function invalidateRoomsCache(): void {
  roomsCache.delete('public');
}
