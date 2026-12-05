import type { GenerationMode } from './generator';
import type { WordPack } from './word-packs';

export type Team = 'red' | 'blue';
export type CardRole = 'red' | 'blue' | 'neutral' | 'assassin';
export type CardKind = CardRole;
export type PlayerRole = 'captain' | 'operative' | 'spectator';
export type GameMode = 'casual' | 'advanced';
export type GamePhase = 'clue' | 'guess' | 'finished';
export type TimerStage = 'captain' | 'guessers_waiting_clue' | 'guessers' | 'off';
export type ClueCount = number;
export type FinishReason = 'assassin' | 'all_words' | 'bonus_card' | null;
export type DisputeStatus = 'none' | 'pending' | 'upheld' | 'rejected' | 'expired';

export interface HyphenatedText {
  raw: string;
  formatted: string;
}

export interface BoardCardDTO {
  id: string;
  text: HyphenatedText;
  role?: CardRole;
  revealed: boolean;
  isBonus?: boolean;
}

export interface PickedWordDTO {
  cardId: string;
  word: string;
  role: CardRole;
  isBonus?: boolean;
}

export interface BoardLayoutConfig {
  starting: number;
  second: number;
}

export interface ClueDTO {
  id: string;
  turn: number;
  team: Team;
  clue: HyphenatedText;
  count: ClueCount;
  isPass?: boolean;
  picks: PickedWordDTO[];
  bonusPicks: PickedWordDTO[];
  isCurrent: boolean;
  submittedAt: number;
  editExpiresAt: number;
  editRemainingGraceMs: number | null;
  captainEdited: boolean;
  editedByHost: boolean;
  disputeStatus: DisputeStatus;
}

export type CueKind =
  | 'clue_submitted'
  | 'captain_clue_edited'
  | 'host_clue_edited'
  | 'card_own'
  | 'card_neutral'
  | 'card_enemy'
  | 'card_assassin'
  | 'turn_passed'
  | 'overtime_started'
  | 'game_reshuffled'
  | 'dispute_filed'
  | 'dispute_upheld'
  | 'dispute_rejected'
  | 'bonus_revealed'
  | 'game_won';

export interface CodenamesCue {
  seq: number;
  kind: CueKind;
  hostOnly: boolean;
}

export interface CodenamesViewer {
  playerId: string;
  role: PlayerRole;
  team: Team | null;
  isHost?: boolean;
}

export interface CodenamesCard extends BoardCardDTO {
  role: CardRole;
  revealedBy: Team | 'bonus' | null;
  isBonus: boolean;
}

export interface CodenamesDispute {
  id: number;
  clueId: string;
  clueTurn: number;
  clueTeam: Team;
  clueWord: string;
  clueCount: number;
  filedByPlayerId: string;
  filedByLabel: string;
  reason: string;
  status: 'pending' | 'upheld' | 'rejected' | 'expired';
  createdAt: number;
  expiresAt: number;
}

export interface TimerConfig {
  enabled: boolean;
  firstCaptainSeconds: number;
  captainSeconds: number;
  guessSeconds: number;
  correctBonusSeconds: number;
}

export interface CodenamesTimer {
  enabled: boolean;
  stage: TimerStage;
  isFirstCaptainTurn: boolean;
  startedAt: number;
  endsAt: number;
  pausedRemainingMs: number | null;
  manualPaused: boolean;
  pausedByDispute: boolean;
  markHoldAfterPause?: boolean;
}

export interface PingMark {
  cardId: string;
  team: Team;
  selectedAt: number;
}

export interface EndTurnVote {
  team: Team;
  selectedAt: number;
}

export interface CardPingEvent {
  id: string;
  cardId: string;
  playerId: string;
  team: Team;
  isOpponent: boolean;
  createdAt: number;
}

export interface CardPickTimer {
  cardId: string;
  activeStartTimes: number[];
  teamSize: number;
}

export interface EndTurnTimer {
  activeStartTimes: number[];
  teamSize: number;
}

export type JournalEntryCode =
  | 'GAME_CREATED'
  | 'WORDS_RESHUFFLED'
  | 'HOST_CLUE_EDITED'
  | 'DISPUTE_FILED'
  | 'DISPUTE_UPHELD'
  | 'DISPUTE_REJECTED'
  | 'DISPUTE_AUTO_REJECTED'
  | 'DISPUTE_EXPIRED'
  | 'BONUS_REVEALED'
  | 'GAME_WON'
  | 'TIMER_PAUSED'
  | 'TIMER_RESUMED';

export interface CodenamesJournalEntry {
  id: number;
  ts: number;
  code: JournalEntryCode;
  params: Record<string, string | number | boolean>;
  hostOnly?: boolean;
}

export interface CodenamesState {
  mode: GameMode;
  packSlugs: string[];
  recentNorms: string[];
  /** Внутренняя память текущего цикла без FIFO-обрезки; нужна для 64 партий. */
  usedNorms: string[];
  boardLayout?: BoardLayoutConfig;
  cards: CodenamesCard[];
  phase: GamePhase;
  activeTeam: Team;
  startingTeam: Team;
  clue: ClueDTO | null;
  revealedThisTurn: number;
  winner: Team | null;
  finishReason: FinishReason;
  turn: number;
  timerConfig: TimerConfig;
  timer: CodenamesTimer;
  pings: Record<string, PingMark>;
  endTurnVotes: Record<string, EndTurnVote>;
  activeOperativeCount: number;
  opponentPingReadyAt: Record<string, number>;
  recentPingEvents: CardPingEvent[];
  turnLog: ClueDTO[];
  unattachedBonusPicks: PickedWordDTO[];
  disputes: CodenamesDispute[];
  pendingPenaltyBonusFor: Team | null;
  selectedBonusCardId: string | null;
  journal: CodenamesJournalEntry[];
  nextIds: {
    clue: number;
    dispute: number;
    journal: number;
    cue: number;
    ping: number;
  };
  lastCue: CodenamesCue | null;
}

export type CodenamesPublicCard = BoardCardDTO;

export interface CodenamesView {
  mode: GameMode;
  boardLayout?: BoardLayoutConfig;
  cards: CodenamesPublicCard[];
  phase: GamePhase;
  activeTeam: Team;
  startingTeam: Team;
  clue: ClueDTO | null;
  revealedThisTurn: number;
  winner: Team | null;
  finishReason: FinishReason;
  turn: number;
  timerConfig: TimerConfig;
  timer: CodenamesTimer;
  remaining: Record<Team, number>;
  pings: Record<string, string>;
  pickTimers: CardPickTimer[];
  endTurnVotes: string[];
  endTurnTimer: EndTurnTimer | null;
  recentPingEvents: CardPingEvent[];
  viewerOpponentPingReadyAt: number;
  turnLog: ClueDTO[];
  unattachedBonusPicks: PickedWordDTO[];
  disputes: CodenamesDispute[];
  activeDispute: CodenamesDispute | null;
  disputeExpiresAt: number | null;
  pendingPenaltyBonusFor: Team | null;
  selectedBonusCardId: string | null;
  journal: CodenamesJournalEntry[];
  lastCue: { seq: number; kind: CueKind } | null;
}

export type CodenamesAction =
  | { type: 'submit_clue'; word: string; count: ClueCount }
  | { type: 'captain_edit_clue'; clueId: string; word: string; count: ClueCount }
  | { type: 'host_edit_clue'; clueId: string; word: string; count: ClueCount }
  | { type: 'toggle_ping'; cardId: string }
  | { type: 'ping_card'; cardId: string }
  | { type: 'reveal_card'; cardId: string }
  | { type: 'end_turn' }
  | { type: 'skip_turn' }
  | { type: 'toggle_timer_pause' }
  | { type: 'file_dispute'; clueId: string; reason: string; filedByLabel?: string }
  | { type: 'resolve_dispute'; disputeId: number; uphold: boolean }
  | { type: 'select_bonus_card'; cardId: string }
  | { type: 'confirm_bonus_reveal' };

export interface CreateGameOptions {
  packs?: readonly WordPack[];
  words?: readonly HyphenatedText[];
  recentNorms?: readonly string[];
  usedNorms?: readonly string[];
  seed: number;
  now: number;
  mode?: GameMode;
  startingTeam?: Team;
  timerConfig?: Partial<TimerConfig>;
  boardLayout?: BoardLayoutConfig;
  initialCue?: CueKind | null;
  minCueSeq?: number;
}

export interface ReshuffleWordsOptions {
  packs?: readonly WordPack[];
  words?: readonly HyphenatedText[];
  recentNorms?: readonly string[];
  usedNorms?: readonly string[];
  seed: number;
  now: number;
  startingTeam?: Team;
  boardLayout?: BoardLayoutConfig;
}

export interface StepContext {
  now: number;
  graceMs?: number;
  activeOperativeIds?: readonly string[];
}

export type CodenamesErrorCode =
  | 'ERR_GAME_FINISHED'
  | 'ERR_NOT_YOUR_TURN'
  | 'ERR_INVALID_ACTION'
  | 'ERR_INVALID_CLUE'
  | 'ERR_CLUE_FORMAT'
  | 'ERR_CLUE_TOO_LONG'
  | 'ERR_CLUE_SPAM'
  | 'ERR_CLUE_HAS_DIGITS'
  | 'ERR_CLUE_HYPHEN_ADVANCED'
  | 'ERR_CLUE_INVALID_CHARS'
  | 'ERR_CLUE_COUNT_RANGE'
  | 'ERR_CLUE_MATCHES_BOARD'
  | 'ERR_EDIT_WINDOW_EXPIRED'
  | 'ERR_EDIT_ALREADY_USED'
  | 'ERR_EDIT_AFTER_REVEAL'
  | 'ERR_HOST_ONLY'
  | 'ERR_CAPTAIN_ONLY'
  | 'ERR_WAITING_CLUE_OVERTIME'
  | 'ERR_DISPUTE_UNAVAILABLE'
  | 'ERR_DISPUTE_PENDING'
  | 'ERR_DISPUTE_NOT_FOUND'
  | 'ERR_DISPUTE_ALREADY_RESOLVED'
  | 'ERR_DISPUTE_EXPIRED'
  | 'ERR_BONUS_UNAVAILABLE'
  | 'ERR_BONUS_WRONG_COLOR'
  | 'ERR_BONUS_NOT_SELECTED'
  | 'ERR_TIMER_DISABLED'
  | 'ERR_CARD_NOT_FOUND'
  | 'ERR_CARD_REVEALED'
  | 'ERR_PING_COOLDOWN';
