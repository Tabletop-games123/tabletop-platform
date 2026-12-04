import {
  normalizeUserStats,
  type PublicProfile,
  type UserCosmetics,
  type UserEntitlements,
  type UserStats,
} from '@tabletop/shared';

export interface UserRecord extends PublicProfile {
  discordId: string;
  discordUsername: string;
  updatedAt: string;
  /** Только серверное поле модерации; в PublicProfile не отдаётся. */
  isBanned?: boolean;
  entitlements?: UserEntitlements;
}

export interface DiscordUserInput {
  discordId: string;
  discordUsername: string;
  avatarUrl: string | null;
  displayName: string;
}

export interface ProfilePatch {
  displayName?: string | undefined;
  avatarUrl?: string | null | undefined;
  bannerId?: string | undefined;
  frameId?: string | undefined;
  titleId?: string | null | undefined;
  visibleBadgeIds?: string[] | undefined;
}

export interface StatsIncrement {
  gameId: string;
  playedSeconds: number;
  gamesPlayed: number;
  wins: number;
  captainGames: number;
  guesserGames: number;
}

export interface UserStore {
  getById(id: string): Promise<UserRecord | null>;
  getByIds(ids: readonly string[]): Promise<UserRecord[]>;
  getByDiscordId(discordId: string): Promise<UserRecord | null>;
  search(query: string, excludeUserId: string, limit: number): Promise<UserRecord[]>;
  upsertDiscord(input: DiscordUserInput): Promise<UserRecord>;
  updateProfile(id: string, patch: ProfilePatch): Promise<UserRecord | null>;
  incrementStats(id: string, input: StatsIncrement): Promise<void>;
  close(): Promise<void>;
}

export function publicProfile(user: UserRecord): PublicProfile {
  return {
    id: user.id,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    cosmetics: user.cosmetics,
    stats: normalizeUserStats(user.stats),
    createdAt: user.createdAt,
  };
}

export function mergeCosmetics(
  current: UserCosmetics,
  patch: ProfilePatch,
): UserCosmetics {
  return {
    ...current,
    ...(patch.bannerId !== undefined ? { bannerId: patch.bannerId } : {}),
    ...(patch.frameId !== undefined ? { frameId: patch.frameId } : {}),
    ...(patch.titleId !== undefined ? { titleId: patch.titleId } : {}),
    ...(patch.visibleBadgeIds !== undefined ? { visibleBadgeIds: [...patch.visibleBadgeIds] } : {}),
  };
}

export function addStats(current: UserStats, input: StatsIncrement): UserStats {
  const stats = normalizeUserStats(current);
  const game = stats.byGame[input.gameId] ?? {
    gamesPlayed: 0,
    wins: 0,
    secondsPlayed: 0,
  };
  return {
    gamesPlayed: stats.gamesPlayed + input.gamesPlayed,
    wins: stats.wins + input.wins,
    captainGames: stats.captainGames + input.captainGames,
    guesserGames: stats.guesserGames + input.guesserGames,
    byGame: {
      ...stats.byGame,
      [input.gameId]: {
        gamesPlayed: game.gamesPlayed + input.gamesPlayed,
        wins: game.wins + input.wins,
        secondsPlayed: game.secondsPlayed + Math.max(0, Math.round(input.playedSeconds)),
      },
    },
  };
}
