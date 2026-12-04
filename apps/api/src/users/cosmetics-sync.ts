import {
  BANNER_CATALOG,
  FRAME_CATALOG,
  isKnownTitle,
} from '@tabletop/shared';

import type { AdminStore } from '../admin/store';
import { invalidateComments, invalidateProfile } from '../cache';
import type { RoomService } from '../rooms/room-service';
import { publicProfile, type ProfilePatch, type UserRecord, type UserStore } from './types';

export const SUPPORTER_BUILTIN_COSMETICS = new Set([
  'supporter_gold',
  'supporter_prism',
  'table_keeper',
]);

/**
 * Проверяет, что все надетые пользователем элементы кастомизации по-прежнему
 * ему доступны (по бесплатным каталогам, правам hasPlus или выданным предметам).
 * Если права на предмет отозваны или предмет удалён/отключён — сбрасывает его
 * в БД, инвалидирует кеш и синхронизирует профиль в активных комнатах.
 */
export async function reconcileUserCosmetics(
  userId: string,
  deps: {
    users: UserStore;
    admin: AdminStore;
    service?: Pick<RoomService, 'updateProfileForUser'>;
  },
): Promise<UserRecord | null> {
  const user = await deps.users.getById(userId);
  if (!user) return null;

  const hasPlus = user.entitlements?.hasPlus === true;
  const available = await deps.admin.availableCosmetics(user.id, hasPlus, user.cosmetics.badgeIds);

  const ownedBanners = new Set(available.filter((c) => c.category === 'banner').map((c) => c.slug));
  const ownedFrames = new Set(available.filter((c) => c.category === 'frame').map((c) => c.slug));
  const ownedTitles = new Set(available.filter((c) => c.category === 'title').map((c) => c.slug));
  const ownedBadges = new Set([
    ...user.cosmetics.badgeIds,
    ...available.filter((c) => c.category === 'badge').map((c) => c.slug),
  ]);

  const patch: ProfilePatch = {};
  let changed = false;

  const curBanner = user.cosmetics.bannerId;
  const bannerOk = (BANNER_CATALOG.some((b) => b.id === curBanner) && !SUPPORTER_BUILTIN_COSMETICS.has(curBanner))
    || ownedBanners.has(curBanner);
  if (!bannerOk) {
    patch.bannerId = 'default';
    changed = true;
  }

  const curFrame = user.cosmetics.frameId;
  const frameOk = (FRAME_CATALOG.some((f) => f.id === curFrame) && !SUPPORTER_BUILTIN_COSMETICS.has(curFrame))
    || ownedFrames.has(curFrame);
  if (!frameOk) {
    patch.frameId = 'none';
    changed = true;
  }

  const curTitle = user.cosmetics.titleId;
  if (curTitle) {
    const titleOk = (isKnownTitle(curTitle) && !SUPPORTER_BUILTIN_COSMETICS.has(curTitle))
      || ownedTitles.has(curTitle);
    if (!titleOk) {
      patch.titleId = null;
      changed = true;
    }
  }

  if (user.cosmetics.visibleBadgeIds) {
    const filtered = user.cosmetics.visibleBadgeIds.filter((id) => ownedBadges.has(id));
    if (filtered.length !== user.cosmetics.visibleBadgeIds.length) {
      patch.visibleBadgeIds = filtered;
      changed = true;
    }
  }

  if (!changed) {
    return user;
  }

  const updated = await deps.users.updateProfile(user.id, patch);
  if (!updated) return user;

  invalidateProfile(updated.id);
  invalidateComments(updated.id);
  if (deps.service) {
    void deps.service.updateProfileForUser(updated.id, publicProfile(updated)).catch(() => undefined);
  }
  return updated;
}
