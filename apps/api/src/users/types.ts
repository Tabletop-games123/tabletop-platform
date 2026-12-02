import type { PublicProfile, UserCosmetics, UserStats } from '@tabletop/shared';

export interface UserRecord extends PublicProfile {
  discordId: string;
  discordUsername: string;
  updatedAt: string;
}

export interface DiscordUserInput {
  discordId: string;
  discordUsername: string;
  avatarUrl: string | null;
  displayName: string;
}

export interface ProfilePatch {
  displayName?: string | undefined;
  avatarSeed?: string | null | undefined;
  bannerId?: string | undefined;
  frameId?: string | undefined;
  titleId?: string | null | undefined;
}

export interface UserStore {
  getById(id: string): Promise<UserRecord | null>;
  getByDiscordId(discordId: string): Promise<UserRecord | null>;
  upsertDiscord(input: DiscordUserInput): Promise<UserRecord>;
  updateProfile(id: string, patch: ProfilePatch): Promise<UserRecord | null>;
  incrementStats(id: string, input: { gamesPlayed: number; wins: number; captainGames: number; guesserGames: number }): Promise<void>;
  close(): Promise<void>;
}

export function publicProfile(user: UserRecord): PublicProfile {
  return {
    id: user.id,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    cosmetics: user.cosmetics,
    stats: user.stats,
    createdAt: user.createdAt,
  };
}

export function mergeCosmetics(
  current: UserCosmetics,
  patch: ProfilePatch,
): UserCosmetics {
  return {
    ...current,
    ...(patch.avatarSeed !== undefined ? { avatarSeed: patch.avatarSeed } : {}),
    ...(patch.bannerId !== undefined ? { bannerId: patch.bannerId } : {}),
    ...(patch.frameId !== undefined ? { frameId: patch.frameId } : {}),
    ...(patch.titleId !== undefined ? { titleId: patch.titleId } : {}),
  };
}

export function addStats(current: UserStats, input: { gamesPlayed: number; wins: number; captainGames: number; guesserGames: number }): UserStats {
  return {
    gamesPlayed: current.gamesPlayed + input.gamesPlayed,
    wins: current.wins + input.wins,
    captainGames: current.captainGames + input.captainGames,
    guesserGames: current.guesserGames + input.guesserGames,
  };
}
