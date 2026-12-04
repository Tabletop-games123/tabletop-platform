import { createHash } from 'node:crypto';

import { LRUCache } from 'lru-cache';
import type { CosmeticItem, ProfileCommentsResponse, PublicProfile } from '@tabletop/shared';

const TTL_MS = 2 * 60 * 1000;

export const profileCache = new LRUCache<string, PublicProfile>({
  max: 1000,
  ttl: TTL_MS,
});

interface CatalogCacheEntry {
  etag: string;
  items: CosmeticItem[];
}

export const cosmeticCatalogCache = new LRUCache<string, CatalogCacheEntry>({
  max: 4,
  ttl: 60 * 1000,
});

interface CommentCacheEntry {
  etag: string;
  data: ProfileCommentsResponse;
}

const commentKeysByUser = new Map<string, Set<string>>();

export const commentCache = new LRUCache<string, CommentCacheEntry>({
  max: 1000,
  ttl: TTL_MS,
  dispose: (_value, key) => {
    const userId = key.split(':')[0];
    if (!userId) return;
    const set = commentKeysByUser.get(userId);
    if (set) {
      set.delete(key);
      if (set.size === 0) {
        commentKeysByUser.delete(userId);
      }
    }
  },
});

export function commentCacheKey(userId: string, limit: number, offset: number, cursor?: string): string {
  return `${userId}:${limit}:${cursor ?? ''}:${offset}`;
}

export function rememberCommentKey(userId: string, key: string): void {
  let set = commentKeysByUser.get(userId);
  if (!set) {
    set = new Set();
    commentKeysByUser.set(userId, set);
  }
  set.add(key);
}

export function etagOf(value: unknown): string {
  return `"${createHash('sha256').update(JSON.stringify(value)).digest('base64url').slice(0, 27)}"`;
}

export function etagOfBuffer(value: Buffer): string {
  return `"${createHash('sha256').update(value).digest('base64url').slice(0, 27)}"`;
}

export function invalidateProfile(userId: string): void {
  profileCache.delete(userId);
}

export function invalidateAllProfiles(): void {
  profileCache.clear();
}

export function invalidateCosmeticCatalog(): void {
  cosmeticCatalogCache.clear();
}

export function invalidateComments(userId: string): void {
  const keys = commentKeysByUser.get(userId);
  if (keys) {
    for (const key of keys) {
      commentCache.delete(key);
    }
    commentKeysByUser.delete(userId);
  }
}
