import type { ProfileCommentsResponse, PublicProfile } from '@tabletop/shared';

import { getProfileComments, getPublicProfile } from './api';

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

export async function cachedPublicProfile(id: string): Promise<PublicProfile> {
  const cached = profileCache.get(id);
  if (cached) return cached;
  const profile = await getPublicProfile(id);
  profileCache.set(id, profile);
  return profile;
}

/** Кэшируем только первую страницу комментариев — этого достаточно для модалки. */
export async function cachedProfileComments(userId: string): Promise<ProfileCommentsResponse> {
  const cached = commentsCache.get(userId);
  if (cached) return cached;
  const page = await getProfileComments(userId, 20, 0);
  commentsCache.set(userId, page);
  return page;
}

export function invalidateProfileCache(id: string): void {
  profileCache.delete(id);
}

export function invalidateCommentsCache(userId: string): void {
  commentsCache.delete(userId);
}
