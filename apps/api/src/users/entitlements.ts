import {
  DEFAULT_USER_ENTITLEMENTS,
  type PublicProfile,
  type UserEntitlements,
} from '@tabletop/shared';

/**
 * Абстрактные права пользователя. Платёжный слой позже сможет переопределять
 * эту функцию, не меняя комнаты, игры и UI-протокол.
 */
export function entitlementsForProfile(
  profile?: (PublicProfile & { entitlements?: UserEntitlements }) | null,
): UserEntitlements {
  if (!profile?.entitlements) {
    return { ...DEFAULT_USER_ENTITLEMENTS, unlockedDecks: [] };
  }
  return {
    hasPlus: Boolean(profile.entitlements.hasPlus),
    unlockedDecks: [...(profile.entitlements.unlockedDecks ?? [])],
  };
}
