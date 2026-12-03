import {
  DEFAULT_USER_ENTITLEMENTS,
  type PublicProfile,
  type UserEntitlements,
} from '@tabletop/shared';

/**
 * Абстрактные права пользователя. Платёжный слой позже сможет переопределять
 * эту функцию, не меняя комнаты, игры и UI-протокол.
 */
export function entitlementsForProfile(profile?: PublicProfile | null): UserEntitlements {
  if (!profile) {
    return { ...DEFAULT_USER_ENTITLEMENTS, unlockedDecks: [] };
  }
  return {
    ...DEFAULT_USER_ENTITLEMENTS,
    unlockedDecks: [...DEFAULT_USER_ENTITLEMENTS.unlockedDecks],
  };
}
