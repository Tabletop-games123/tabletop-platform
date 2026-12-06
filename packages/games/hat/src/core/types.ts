export type HatTeamId = 'red' | 'blue' | 'green' | 'yellow';

export const HAT_TEAM_ORDER: readonly HatTeamId[] = ['red', 'blue', 'green', 'yellow'] as const;

export type HatPhase = 'ready' | 'explaining' | 'review' | 'finished';

export type HatWordOutcome = 'guessed' | 'skipped' | 'timeout';

export type HatRoundsMode = 'classic_3' | 'free_score';

export type HatErrorCode =
  | 'ERR_INVALID_PHASE'
  | 'ERR_FORBIDDEN'
  | 'ERR_INVALID_TEAM'
  | 'ERR_NO_EXPLAINER'
  | 'ERR_EMPTY_HAT'
  | 'ERR_ENTRY_NOT_FOUND'
  | 'ERR_INVALID_CONFIG';

export class HatRuleError extends Error {
  readonly code: HatErrorCode;

  constructor(code: HatErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'HatRuleError';
    this.code = code;
  }
}

export interface HatConfig {
  teamCount: 2 | 3 | 4;
  turnSeconds: number;
  hatSize: number;
  targetScore: number;
  skipPenalty: 0 | -1;
  roundsMode: HatRoundsMode;
}

export const DEFAULT_HAT_CONFIG: HatConfig = {
  teamCount: 2,
  turnSeconds: 60,
  hatSize: 30,
  targetScore: 30,
  skipPenalty: -1,
  roundsMode: 'classic_3',
};

export interface HatTeamState {
  id: HatTeamId;
  score: number;
  memberIds: string[];
  explainerId: string | null;
}

export interface HatTurnLogEntry {
  id: string;
  word: string;
  outcome: HatWordOutcome;
  delta: number;
  wordNumber: number;
  at: number;
}

export interface HatTimerState {
  durationMs: number;
  endsAt: number;
  paused: boolean;
  pausedRemainingMs: number | null;
}

export type HatCueKind =
  | 'turn_started'
  | 'word_guessed'
  | 'word_skipped'
  | 'turn_timeout'
  | 'turn_finished'
  | 'round_changed'
  | 'game_finished'
  | 'game_reshuffled';

export interface HatCue {
  seq: number;
  kind: HatCueKind;
  at: number;
}

export interface HatJournalEntry {
  seq: number;
  code: string;
  params: Record<string, string | number | boolean>;
  at: number;
}

export interface HatState {
  seed: number;
  config: HatConfig;
  phase: HatPhase;
  round: 1 | 2 | 3;
  turnNumber: number;
  activeTeamIndex: number;
  teams: HatTeamState[];
  /** Полный список слов текущей шляпы (заморожен при старте партии). */
  allWords: string[];
  /** Слова, оставшиеся в шляпе в текущем раунде (первый элемент — активная карточка в explaining). */
  remainingWords: string[];
  /** Сколько слов было показано в текущем ходе. */
  turnWordsSeen: number;
  /** Счёт активной команды на момент старта хода (база для честного пересчёта ленты в review). */
  turnBaseScore: number;
  /** Текущая/последняя лента хода (уже обработанные слова). */
  turnLog: HatTurnLogEntry[];
  timer: HatTimerState;
  winner: HatTeamId | 'draw' | null;
  finishReason: 'target_score' | 'rounds_complete' | null;
  lastCue: HatCue | null;
  cueSeq: number;
  journal: HatJournalEntry[];
  journalSeq: number;
}

export interface HatViewer {
  playerId: string;
  isHost: boolean;
  /** Комнатная блокировка переходов по командам/ролям для не-хостов (снимается после завершения партии). */
  rolesLocked?: boolean;
}

export interface HatStepContext {
  now: number;
}

export interface HatTeamView {
  id: HatTeamId;
  score: number;
  memberIds: string[];
  explainerId: string | null;
}

export interface HatView {
  phase: HatPhase;
  config: HatConfig;
  round: 1 | 2 | 3;
  totalRounds: 1 | 3;
  turnNumber: number;
  activeTeam: HatTeamId;
  activeExplainerId: string | null;
  teams: HatTeamView[];
  /** Количество оставшихся слов в шляпе (включая активную карточку). */
  wordsRemaining: number;
  wordsTotal: number;
  /** Порядковый номер текущей карточки в шляпе текущего хода (1-based). */
  currentWordIndex: number;
  /** Слово видит ТОЛЬКО текущий объясняющий в фазе explaining; для остальных строго null. */
  currentWord: string | null;
  /** Может ли текущий зритель видеть слово и нажимать Угадали/Пропуск. */
  isExplainer: boolean;
  canStartTurn: boolean;
  canPause: boolean;
  /** Можно ли пропустить текущее слово (ложно для последнего слова в шляпе). */
  canSkip: boolean;
  canReviewEdit: boolean;
  canFinishTurn: boolean;
  turnLog: HatTurnLogEntry[];
  turnDelta: number;
  timer: HatTimerState;
  winner: HatTeamId | 'draw' | null;
  finishReason: 'target_score' | 'rounds_complete' | null;
  lastCue: HatCue | null;
  /** Публичный журнал партии (только коды и данные, без слов). */
  journal: HatJournalEntry[];
}

export type HatAction =
  | { type: 'hat_join_team'; team: HatTeamId; targetPlayerId?: string }
  | { type: 'hat_leave_team'; targetPlayerId?: string }
  | { type: 'hat_set_explainer'; team: HatTeamId; targetPlayerId: string }
  | {
      type: 'hat_configure';
      teamCount?: 2 | 3 | 4;
      turnSeconds?: number;
      hatSize?: number;
      targetScore?: number;
      skipPenalty?: 0 | -1;
      roundsMode?: HatRoundsMode;
    }
  | { type: 'hat_start_turn' }
  | { type: 'hat_mark_word'; outcome: 'guessed' | 'skipped' }
  | { type: 'hat_toggle_pause' }
  | { type: 'hat_toggle_log_outcome'; entryId: string; outcome: HatWordOutcome }
  | { type: 'hat_finish_turn' };
