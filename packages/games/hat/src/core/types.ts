export type HatTeamId = 'red' | 'blue' | 'green' | 'yellow';

export const HAT_TEAM_ORDER: readonly HatTeamId[] = ['red', 'blue', 'green', 'yellow'] as const;

export type HatFormat = 'teams' | 'solo';

export type HatGoalMode = 'score' | 'rounds';

export type HatPhase = 'ready' | 'explaining' | 'review' | 'finished';

export type HatWordOutcome = 'guessed' | 'skipped' | 'timeout';

export type HatDisputeStatus = 'pending' | 'upheld' | 'rejected';

export type HatFinishReason = 'target_score' | 'rounds_complete' | 'host_ended';

export type HatErrorCode =
  | 'ERR_INVALID_PHASE'
  | 'ERR_FORBIDDEN'
  | 'ERR_INVALID_TEAM'
  | 'ERR_NO_EXPLAINER'
  | 'ERR_EMPTY_HAT'
  | 'ERR_ENTRY_NOT_FOUND'
  | 'ERR_INVALID_CONFIG'
  | 'ERR_SKIP_COOLDOWN'
  | 'ERR_SKIP_LIMIT_REACHED'
  | 'ERR_REVIEW_GRACE'
  | 'ERR_DISPUTE_PENDING'
  | 'ERR_DISPUTE_UNAVAILABLE'
  | 'ERR_NOT_ENOUGH_PLAYERS';

export class HatRuleError extends Error {
  readonly code: HatErrorCode;

  constructor(code: HatErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'HatRuleError';
    this.code = code;
  }
}

export const DEFAULT_HAT_LABELS: { errors: Readonly<Record<HatErrorCode, string>> } = {
  errors: {
    ERR_INVALID_PHASE: 'Действие недоступно в текущей фазе',
    ERR_FORBIDDEN: 'Недостаточно прав для этого действия',
    ERR_INVALID_TEAM: 'Команда не активна в текущей раскладке',
    ERR_NO_EXPLAINER: 'В команде нет объясняющего',
    ERR_EMPTY_HAT: 'В колоде не осталось слов',
    ERR_ENTRY_NOT_FOUND: 'Запись в ленте хода не найдена',
    ERR_INVALID_CONFIG: 'Некорректные настройки игры',
    ERR_SKIP_COOLDOWN: 'Подождите секунду перед следующим пропуском',
    ERR_SKIP_LIMIT_REACHED: 'Лимит бесплатных пропусков в этом ходе исчерпан',
    ERR_REVIEW_GRACE: 'Дайте соперникам пару секунд проверить ленту',
    ERR_DISPUTE_PENDING: 'Дождитесь решения Хоста по спору',
    ERR_DISPUTE_UNAVAILABLE: 'Это слово сейчас нельзя оспорить',
    ERR_NOT_ENOUGH_PLAYERS: 'Для старта нужно минимум 2 игрока',
  },
};

export interface HatConfig {
  variant: 'classic';
  format: HatFormat;
  endless: boolean;
  goalMode: HatGoalMode;
  teamCount: 2 | 3 | 4;
  targetScore: number;
  targetRounds: number;
  turnSeconds: number;
  skipPenalty: 0 | -1;
  /** Лимит бесплатных пропусков за ход (актуален только при skipPenalty === 0). */
  freeSkipsPerTurn: number;
}

export const DEFAULT_HAT_CONFIG: HatConfig = {
  variant: 'classic',
  format: 'teams',
  endless: false,
  goalMode: 'score',
  teamCount: 2,
  targetScore: 30,
  targetRounds: 3,
  turnSeconds: 60,
  skipPenalty: -1,
  freeSkipsPerTurn: 3,
};

export interface HatTeamState {
  id: HatTeamId;
  score: number;
  turnsCompleted: number;
  memberIds: string[];
  explainerId: string | null;
}

export interface HatSoloPlayerState {
  id: string;
  score: number;
  turnsAsExplainer: number;
}

export interface HatSoloPair {
  explainerId: string;
  guesserId: string;
}

export interface HatTurnLogEntry {
  id: string;
  word: string;
  outcome: HatWordOutcome;
  delta: number;
  wordNumber: number;
  at: number;
  disputeStatus?: HatDisputeStatus;
}

export interface HatDispute {
  id: string;
  entryId: string;
  word: string;
  team: HatTeamId | null;
  filedByPlayerId: string;
  filedByLabel: string;
  reason: string;
  status: HatDisputeStatus;
  createdAt: number;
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
  | 'dispute_filed'
  | 'dispute_resolved'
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
  /** Счётчик автоперетасовок исчерпанной колоды (для детерминированного seed). */
  deckEpoch: number;
  config: HatConfig;
  phase: HatPhase;
  turnNumber: number;
  activeTeamIndex: number;
  teams: HatTeamState[];
  /** Игроки в соло-формате («Каждый за себя»). */
  soloPlayers: HatSoloPlayerState[];
  /** Архив очков вышедших соло-игроков в текущей партии (восстанавливается при возврате). */
  soloScoreArchive: Record<string, { score: number; turnsAsExplainer: number }>;
  /** Очередь оставшихся пар текущего round-robin цикла (после activePair). */
  soloPairsQueue: HatSoloPair[];
  /** Активная пара текущего хода в соло-формате. */
  activePair: HatSoloPair | null;
  /** Полный словарь партии (заморожен при старте партии). */
  allWords: string[];
  /** Слова, оставшиеся в текущей колоде (первый элемент — активная карточка в explaining). */
  remainingWords: string[];
  /** Игроки активной команды или пары, подтвердившие готовность к ходу в фазе ready. */
  readyPlayerIds: string[];
  /** Сколько слов было показано в текущем ходе (1-based номер текущей карточки в ходе). */
  turnWordsSeen: number;
  /** Базовые очки активной команды (или обоих игроков пары в solo) на момент старта хода. */
  turnBaseScores: Record<string, number>;
  /** Кулдаун на следующий пропуск (epoch ms, сбрасывается в 0 при старте хода). */
  skipCooldownUntil: number;
  /** Сколько пропусков уже использовано в текущем ходе. */
  skipsUsedThisTurn: number;
  /** Текущая/последняя лента хода (уже обработанные слова). */
  turnLog: HatTurnLogEntry[];
  /** Момент времени, до которого не-хост не может подтвердить завершение review. */
  reviewUnlockAt: number;
  /** Активный спор от соперников в фазе review. */
  activeDispute: HatDispute | null;
  disputeSeq: number;
  timer: HatTimerState;
  winner: HatTeamId | 'draw' | null;
  winnerPlayerIds: string[];
  finishReason: HatFinishReason | null;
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
  /** Подключённые участники комнаты (для расчёта requiredReadyCount в проекции). */
  connectedPlayerIds?: readonly string[];
}

export interface HatStepContext {
  now: number;
  /** Подключённые участники комнаты (для автостарта хода при готовности всех онлайн-тиммейтов). */
  connectedPlayerIds?: readonly string[];
}

export interface HatTeamView {
  id: HatTeamId;
  score: number;
  turnsCompleted: number;
  memberIds: string[];
  explainerId: string | null;
}

export interface HatSoloPlayerView {
  id: string;
  score: number;
  turnsAsExplainer: number;
  targetTurns: number | null;
}

export interface HatView {
  format: HatFormat;
  phase: HatPhase;
  config: HatConfig;
  turnNumber: number;
  activeTeam: HatTeamId;
  activeExplainerId: string | null;
  activeGuesserId: string | null;
  teams: HatTeamView[];
  soloPlayers: HatSoloPlayerView[];
  /** Порядковый номер текущей карточки в текущем ходе (1-based). */
  currentWordIndex: number;
  /** Слово видит ТОЛЬКО текущий объясняющий в фазе explaining без паузы; для остальных строго null. */
  currentWord: string | null;
  /** Может ли текущий зритель видеть слово и нажимать Угадали/Пропуск. */
  isExplainer: boolean;
  readyPlayerIds: string[];
  /** Честное число подключённых игроков активной команды/пары (0, если никого нет). */
  requiredReadyCount: number;
  canToggleReady: boolean;
  canForceStart: boolean;
  /** Строго Хост в фазе explaining. */
  canPause: boolean;
  /** Хост может передать ход другой команде/игроку (в ready или review). */
  canHostPassTurn: boolean;
  /** Хост может переиграть текущий ход (в review или на паузе в explaining). */
  canHostReplayTurn: boolean;
  /** Можно ли пропустить текущее слово (учитывает паузу и лимит бесплатных скипов). */
  canSkip: boolean;
  /** Кулдаун на следующий пропуск (ms, отдаётся только объясняющему; остальным 0). */
  skipCooldownUntil: number;
  /** Сколько бесплатных пропусков осталось в ходе (null при skipPenalty === -1). */
  freeSkipsLeft: number | null;
  canReviewEdit: boolean;
  canFinishTurn: boolean;
  reviewUnlockAt: number;
  activeDispute: HatDispute | null;
  canFileDispute: boolean;
  turnLog: HatTurnLogEntry[];
  /** Дельта очков объясняющего / активной команды за ход. */
  turnDelta: number;
  /** Дельта очков отгадывающего в соло-режиме (количество угаданных слов). */
  turnGuesserDelta: number;
  timer: HatTimerState;
  winner: HatTeamId | 'draw' | null;
  winnerPlayerIds: string[];
  finishReason: HatFinishReason | null;
  lastCue: HatCue | null;
  /** Публичный журнал партии (только коды и данные, без слов). */
  journal: HatJournalEntry[];
}

export type HatAction =
  | { type: 'hat_join_team'; team: HatTeamId; targetPlayerId?: string }
  | { type: 'hat_join_solo'; targetPlayerId?: string }
  | { type: 'hat_leave_team'; targetPlayerId?: string }
  | { type: 'hat_set_explainer'; team: HatTeamId; targetPlayerId: string }
  | {
      type: 'hat_configure';
      format?: HatFormat;
      endless?: boolean;
      goalMode?: HatGoalMode;
      teamCount?: 2 | 3 | 4;
      targetScore?: number;
      targetRounds?: number;
      turnSeconds?: number;
      skipPenalty?: 0 | -1;
      freeSkipsPerTurn?: number;
    }
  | { type: 'hat_toggle_ready' }
  | { type: 'hat_force_start_turn' }
  | { type: 'hat_set_active_turn'; team?: HatTeamId; explainerId?: string }
  | { type: 'hat_replay_turn' }
  | { type: 'hat_end_game' }
  | { type: 'hat_mark_word'; outcome: 'guessed' | 'skipped' }
  | { type: 'hat_toggle_pause' }
  | { type: 'hat_toggle_log_outcome'; entryId: string; outcome: HatWordOutcome }
  | { type: 'hat_file_dispute'; entryId: string; reason?: string; filedByLabel?: string }
  | { type: 'hat_resolve_dispute'; disputeId: string; uphold: boolean }
  | { type: 'hat_finish_turn' };
