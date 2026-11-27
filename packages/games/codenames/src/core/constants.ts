import type { CardKind, Team, TimerConfig } from './types';

export const CARD_LAYOUT = {
  starting: 10,
  second: 9,
  neutral: 5,
  assassin: 1,
} as const;

export const MAX_CLUE_LENGTH = 28;
export const MAX_BOARD_WORD_LENGTH = 40;
export const CLUE_EDIT_GRACE_MS = 10_000;
export const DISPUTE_TIMEOUT_MS = 30_000;
export const CONSENSUS_REVEAL_MS = 5_000;
export const OPPONENT_PING_COOLDOWN_MS = 15_000;
export const RECENT_PING_TTL_MS = 3_000;
export const TIMER_GRACE_MS = 400;

export const DEFAULT_TIMER_CONFIG: TimerConfig = {
  enabled: true,
  firstCaptainSeconds: 120,
  captainSeconds: 60,
  guessSeconds: 60,
  correctBonusSeconds: 15,
};

export const OTHER_TEAM: Record<Team, Team> = {
  red: 'blue',
  blue: 'red',
};

export const TEAM_LABELS: Record<Team, string> = {
  red: 'Красные',
  blue: 'Синие',
};

export const KIND_LABELS: Record<CardKind, string> = {
  red: 'Красный агент',
  blue: 'Синий агент',
  neutral: 'Мирный житель',
  assassin: 'Убийца',
};
