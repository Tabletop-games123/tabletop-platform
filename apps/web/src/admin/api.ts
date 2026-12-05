import type { UserEntitlements } from '@tabletop/shared';

export interface AdminMetrics {
  uptimeSeconds: number;
  liveSockets: number;
  roomsByGame: Record<string, number>;
  totalRooms: number;
  activeRooms: number;
  heapUsedBytes: number;
  rssBytes: number;
  eventLoopLagMs: number;
  validationErrors: number;
  roomClosures: Record<string, number>;
  games: Array<{ gameId: string; rooms: number; players: number }>;
  users: { total: number; new24h: number; new7d: number; banned: number; supporters: number };
  maintenance: boolean;
  maintenanceMessage: string;
}

export interface AdminRoom {
  key: string;
  gameId: string;
  status: 'lobby' | 'active' | 'finished';
  kind: 'ephemeral' | 'persistent';
  privacy: string;
  memberCount: number;
  connectedCount: number;
  hostNickname: string;
  lastActivityAt: number;
  createdAt: number;
  pinPriority: number;
}

export interface AdminUser {
  id: string;
  discordId: string;
  discordUsername: string;
  displayName: string;
  avatarUrl: string | null;
  createdAt: string;
  isBanned: boolean;
  banReason: string | null;
  entitlements: UserEntitlements;
  badgeIds: string[];
}

export interface AdminBadge {
  id: string;
  slug: string;
  type: 'title' | 'tag';
  label: string;
  variant: string;
  description: string;
}

export interface AdminAsset {
  id: string;
  mimeType: string;
  size: number;
  createdAt: string;
  usageCount: number;
}

export interface AdminAuditEntry {
  id: string;
  adminUserId: string | null;
  adminName?: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  payload: unknown;
  createdAt: string;
}

export type CosmeticCategory = 'badge' | 'title' | 'frame' | 'banner';

export interface AdminCosmetic {
  id: string;
  slug: string;
  category: CosmeticCategory;
  label: string;
  description: string;
  styleConfig: Record<string, unknown>;
  assetId: string | null;
  grantMode: 'all' | 'manual' | 'rule';
  grantRule: string | null;
  isActive: boolean;
  sortOrder: number;
  ownersCount?: number;
}

async function request<T>(
  path: string,
  { signal, ...init }: Omit<RequestInit, 'signal'> & { signal?: AbortSignal | undefined } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/admin${path}`, {
    credentials: 'include',
    ...init,
    ...(signal ? { signal } : {}),
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...init?.headers,
    },
    });
  } catch (error) {
    if (!(signal?.aborted || (error instanceof Error && error.name === 'AbortError'))) listener?.(false);
    throw error;
  }
  const data = await response.json().catch(() => ({})) as T & { error?: { message?: string } };
  if (!response.ok) {
    listener?.(false);
    throw new Error(data.error?.message ?? `Ошибка запроса (${response.status})`);
  }
  listener?.(true);
  return data;
}

let listener: ((ok: boolean) => void) | null = null;

export function setAdminRequestListener(next: ((ok: boolean) => void) | null): void {
  listener = next;
}

export const adminApi = {
  metrics: (signal?: AbortSignal) => request<AdminMetrics>('/metrics', { signal }),
  rooms: (query: string, status: string, signal?: AbortSignal) => request<{ rooms: AdminRoom[] }>(
    `/rooms?${new URLSearchParams({ ...(query ? { q: query } : {}), ...(status ? { status } : {}) }).toString()}`,
    { signal },
  ),
  roomMembers: (key: string, signal?: AbortSignal) => request<{
    key: string;
    gameId: string;
    members: Array<{
      playerId: string;
      nickname: string;
      role: string;
      team: string | null;
      connected: boolean;
      isHost: boolean;
      isAuthenticated?: boolean;
      userId?: string | null;
    }>;
  }>(`/rooms/${encodeURIComponent(key)}/members`, { signal }),
  closeRoom: (key: string, reason: string) => request<{ ok: boolean }>(
    `/rooms/${encodeURIComponent(key)}/close`,
    { method: 'POST', body: JSON.stringify({ reason }) },
  ),
  moderate: (key: string, playerId: string, action: 'kick' | 'ban') => request<{ ok: boolean }>(
    `/rooms/${encodeURIComponent(key)}/moderate`,
    { method: 'POST', body: JSON.stringify({ playerId, action }) },
  ),
  broadcast: (text: string, tone: 'info' | 'warning') => request<{ ok: boolean }>('/broadcast', {
    method: 'POST',
    body: JSON.stringify({ text, tone }),
  }),
  users: (query: string, filter: string, signal?: AbortSignal) => request<{ users: AdminUser[] }>(
    `/users?q=${encodeURIComponent(query)}&filter=${encodeURIComponent(filter)}`,
    { signal },
  ),
  setEntitlements: (id: string, entitlements: UserEntitlements) => request<{ ok: boolean }>(
    `/users/${encodeURIComponent(id)}/entitlements`,
    { method: 'PATCH', body: JSON.stringify(entitlements) },
  ),
  setBadges: (id: string, badgeIds: string[]) => request<{ ok: boolean }>(
    `/users/${encodeURIComponent(id)}/badges`,
    { method: 'PATCH', body: JSON.stringify({ badgeIds }) },
  ),
  setBan: (id: string, banned: boolean, reason: string) => request<{ ok: boolean }>(
    `/users/${encodeURIComponent(id)}/ban`,
    { method: 'POST', body: JSON.stringify({ banned, reason }) },
  ),
  userComments: (id: string, signal?: AbortSignal) => request<{
    comments: Array<{ id: string; profileUserId: string; content: string; createdAt: string }>;
  }>(`/users/${encodeURIComponent(id)}/comments`, { signal }),
  deleteComment: (id: string) => request<{ ok: boolean }>(
    `/comments/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  ),
  badges: (signal?: AbortSignal) => request<{ badges: AdminBadge[] }>('/badges', { signal }),
  saveBadge: (input: Omit<AdminBadge, 'id'> & { id?: string }) => request<{ badge: AdminBadge }>(
    input.id ? `/badges/${encodeURIComponent(input.id)}` : '/badges',
    { method: input.id ? 'PATCH' : 'POST', body: JSON.stringify(input) },
  ),
  deleteBadge: (id: string) => request<{ ok: boolean }>(
    `/badges/${encodeURIComponent(id)}`,
    { method: 'DELETE' },
  ),
  audit: (offset: number, signal?: AbortSignal) => request<{ entries: AdminAuditEntry[] }>(
    `/audit?limit=50&offset=${offset}`,
    { signal },
  ),
  cosmetics: (signal?: AbortSignal) => request<{ cosmetics: AdminCosmetic[] }>('/cosmetics', { signal }),
  saveCosmetic: (input: Omit<AdminCosmetic, 'id'> & { id?: string }) => {
    const payload = {
      slug: input.slug,
      category: input.category,
      label: input.label,
      description: input.description,
      styleConfig: input.styleConfig,
      assetId: input.assetId ?? null,
      grantMode: input.grantMode,
      grantRule: input.grantRule ?? null,
      isActive: input.isActive,
      sortOrder: input.sortOrder,
    };
    return request<{ cosmetic: AdminCosmetic }>(
      input.id ? `/cosmetics/${encodeURIComponent(input.id)}` : '/cosmetics',
      { method: input.id ? 'PATCH' : 'POST', body: JSON.stringify(payload) },
    );
  },
  deleteCosmetic: (id: string) => request<{ ok: boolean }>(`/cosmetics/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  uploadAsset: (mimeType: string, data: string) => request<{ asset: { id: string } }>('/assets', {
    method: 'POST',
    body: JSON.stringify({ mimeType, data }),
  }),
  userCosmetics: (id: string, signal?: AbortSignal) => request<{ cosmetics: AdminCosmetic[] }>(
    `/users/${encodeURIComponent(id)}/cosmetics`,
    { signal },
  ),
  grantCosmetic: (userId: string, cosmeticId: string) => request<{ ok: boolean }>(
    `/users/${encodeURIComponent(userId)}/cosmetics`,
    { method: 'POST', body: JSON.stringify({ cosmeticId }) },
  ),
  grantCosmeticsBulk: (userId: string, cosmeticIds: string[]) => request<{ ok: boolean }>(
    `/users/${encodeURIComponent(userId)}/cosmetics/bulk`,
    { method: 'POST', body: JSON.stringify({ cosmeticIds }) },
  ),
  revokeCosmetic: (userId: string, cosmeticId: string) => request<{ ok: boolean }>(
    `/users/${encodeURIComponent(userId)}/cosmetics/${encodeURIComponent(cosmeticId)}`,
    { method: 'DELETE' },
  ),
  maintenance: (enabled: boolean, message = '') => request<{ ok: boolean; enabled: boolean; message: string }>('/maintenance', {
    method: 'POST', body: JSON.stringify({ enabled, message }),
  }),
  pinRoom: (key: string, pinned: boolean) => request<{ ok: boolean }>(`/rooms/${encodeURIComponent(key)}/pin`, {
    method: 'POST', body: JSON.stringify({ pinned }),
  }),
  resetSessions: (id: string) => request<{ ok: boolean }>(`/users/${encodeURIComponent(id)}/reset-sessions`, { method: 'POST' }),
  assets: (signal?: AbortSignal) => request<{ assets: AdminAsset[] }>('/assets', { signal }),
  deleteAsset: (id: string) => request<{ ok: boolean }>(`/assets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  announceRoom: (key: string, text: string, tone: 'info' | 'warning') => request<{ ok: boolean }>(
    `/rooms/${encodeURIComponent(key)}/announce`,
    { method: 'POST', body: JSON.stringify({ text, tone }) },
  ),
  bulkGrant: (cosmeticId: string, discordIds: string[]) => request<{ granted: number; missing: string[] }>(
    `/cosmetics/${encodeURIComponent(cosmeticId)}/bulk-grant`,
    { method: 'POST', body: JSON.stringify({ discordIds }) },
  ),
  auditFiltered: (offset: number, action: string, q: string, targetId: string, signal?: AbortSignal) => request<{ entries: AdminAuditEntry[] }>(
    `/audit?limit=50&offset=${offset}${action ? `&action=${encodeURIComponent(action)}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}${targetId ? `&targetId=${encodeURIComponent(targetId)}` : ''}`,
    { signal },
  ),
};
