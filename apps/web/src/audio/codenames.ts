import type { CueKind } from '@tabletop/game-codenames/core';
import { isSoundMuted, playAudioAsset, registerSoundAssets, type SoundAssetSpec } from './engine';
import type { PlatformSoundId } from './platform';
import sources from './resolved-sources.json';

export type CodenamesSoundId =
  | 'card_pick'
  | 'card_own'
  | 'card_neutral'
  | 'card_enemy'
  | 'bonus_revealed'
  | 'game_reshuffled'
  | 'clue_submitted'
  | 'captain_clue_edited'
  | 'host_clue_edited'
  | 'turn_passed'
  | 'dispute_rejected'
  | 'card_assassin'
  | 'game_won'
  | 'dispute_filed'
  | 'dispute_upheld';

export const CODENAMES_SOUND_ASSETS: Record<CodenamesSoundId, SoundAssetSpec> = {
  // Tier 1: Quiet / frequent game cues (0.12 - 0.18)
  card_pick: { src: sources.card_pick, volume: 0.30, pitchJitter: 0.04, debounceMs: 45 },

  // Tier 2: Medium game events (0.28 - 0.38)
  card_own: { src: sources.card_own, volume: 0.36, pitchJitter: 0.03, debounceMs: 45 },
  card_neutral: { src: sources.card_neutral, volume: 0.32, debounceMs: 45 },
  card_enemy: { src: sources.card_enemy, volume: 0.35, debounceMs: 45 },
  bonus_revealed: { src: sources.bonus_revealed, volume: 0.38, debounceMs: 50 },
  game_reshuffled: { src: sources.game_reshuffled, volume: 0.36, debounceMs: 50 },
  clue_submitted: { src: sources.clue_submitted, volume: 0.32, debounceMs: 50 },
  captain_clue_edited: { src: sources.captain_clue_edited, volume: 0.14, debounceMs: 50 },
  host_clue_edited: { src: sources.host_clue_edited, volume: 0.16, debounceMs: 50 },
  turn_passed: { src: sources.turn_passed, volume: 0.28, debounceMs: 50 },
  dispute_rejected: { src: sources.dispute_rejected, volume: 0.32, debounceMs: 50 },

  // Tier 3: Accent / high-impact game events (0.45 - 0.54)
  card_assassin: { src: sources.card_assassin, volume: 0.54, debounceMs: 50 },
  game_won: { src: sources.game_won, volume: 0.54, debounceMs: 50 },
  dispute_filed: { src: sources.dispute_filed, volume: 0.50, debounceMs: 50 },
  dispute_upheld: { src: sources.dispute_upheld, volume: 0.45, debounceMs: 50 },
};

registerSoundAssets(CODENAMES_SOUND_ASSETS);

const CUE_TO_SOUND_MAP: Record<CueKind, CodenamesSoundId | PlatformSoundId> = {
  clue_submitted: 'clue_submitted',
  captain_clue_edited: 'captain_clue_edited',
  host_clue_edited: 'host_clue_edited',
  card_own: 'card_own',
  card_neutral: 'card_neutral',
  card_enemy: 'card_enemy',
  card_assassin: 'card_assassin',
  turn_passed: 'turn_passed',
  overtime_started: 'timer_overtime',
  game_reshuffled: 'game_reshuffled',
  dispute_filed: 'dispute_filed',
  dispute_upheld: 'dispute_upheld',
  dispute_rejected: 'dispute_rejected',
  bonus_revealed: 'bonus_revealed',
  game_won: 'game_won',
};

export function playCueSound(kind: CueKind, muted = isSoundMuted()): boolean {
  return playAudioAsset(CUE_TO_SOUND_MAP[kind], { muted });
}

export function playCardPickSound(muted = isSoundMuted(), scale = 1): boolean {
  return playAudioAsset('card_pick', { muted, volumeScale: scale });
}
