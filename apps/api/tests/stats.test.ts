import { describe, expect, it } from 'vitest';

import { EMPTY_USER_STATS, normalizeUserStats } from '@tabletop/shared';

import { MemoryMatchRepository } from '../src/rooms/types';
import { MemoryUserStore } from '../src/users/memory';
import { addStats } from '../src/users/types';

describe('статистика игр', () => {
  it('нормализует старую JSONB-статистику без byGame', () => {
    expect(normalizeUserStats({
      gamesPlayed: 3,
      wins: 2,
      captainGames: 1,
      guesserGames: 2,
    })).toEqual({
      gamesPlayed: 3,
      wins: 2,
      captainGames: 1,
      guesserGames: 2,
      byGame: {},
    });
  });

  it('накапливает игры, победы и секунды отдельно для каждой игры', () => {
    const stats = addStats(EMPTY_USER_STATS, {
      gameId: 'cluekeys',
      playedSeconds: 3_600,
      gamesPlayed: 1,
      wins: 1,
      captainGames: 1,
      guesserGames: 0,
    });
    expect(stats).toMatchObject({
      gamesPlayed: 1,
      wins: 1,
      captainGames: 1,
      byGame: {
        cluekeys: { gamesPlayed: 1, wins: 1, secondsPlayed: 3_600 },
      },
    });
  });

  it('начисляет статистику один раз при повторной фиксации матча', async () => {
    const users = new MemoryUserStore();
    const matches = new MemoryMatchRepository(users);
    const user = await users.upsertDiscord({
      discordId: 'discord-stats',
      discordUsername: 'stats',
      avatarUrl: null,
      displayName: 'Статистик',
    });
    const input = {
      matchId: '00000000-0000-4000-8000-000000000001',
      roomCode: 'ABC123',
      gameId: 'cluekeys',
      mode: 'casual',
      seed: 1,
      engineVersion: 1,
      winner: 'red',
      reason: 'all_words',
      participants: [{
        playerId: 'p1',
        nickname: 'Статистик',
        role: 'captain',
        team: 'red',
        userId: user.id,
      }],
      facts: [],
      initialSnapshot: {},
      actions: [],
      startedAt: 1_000_000,
      finishedAt: 4_600_000,
    };

    await matches.persistMatchFinish(input);
    await matches.persistMatchFinish(input);

    const updated = await users.getById(user.id);
    expect(updated?.stats).toMatchObject({
      gamesPlayed: 1,
      wins: 1,
      captainGames: 1,
      byGame: {
        cluekeys: { gamesPlayed: 1, wins: 1, secondsPlayed: 3_600 },
      },
    });
  });
});
