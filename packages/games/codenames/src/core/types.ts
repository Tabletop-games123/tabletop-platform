export type Team = 'red' | 'blue';
export type CardRole = 'red' | 'blue' | 'neutral' | 'assassin';
export type CardKind = CardRole;
export type PlayerRole = 'captain' | 'operative' | 'spectator';
export type GamePhase = 'clue' | 'guess' | 'finished';
export type ClueCount = number | '∞';
export type FinishReason = 'assassin' | 'all_words' | null;

export interface HyphenatedText {
  raw: string;
  formatted: string;
}

export interface BoardCardDTO {
  id: string;
  text: HyphenatedText;
  role?: CardRole;
  revealed: boolean;
}

export interface PickedWordDTO {
  cardId: string;
  word: string;
  role: CardRole;
}

export interface ClueDTO {
  id: string;
  team: Team;
  clue: HyphenatedText;
  count: ClueCount;
  picks: PickedWordDTO[];
  isCurrent: boolean;
}

export interface CodenamesViewer {
  playerId: string;
  role: PlayerRole;
  team: Team | null;
}

export interface CodenamesCard extends BoardCardDTO {
  role: CardRole;
}

export interface CodenamesTimer {
  startedAt: number;
  endsAt: number;
}

export interface PingMark {
  cardId: string;
  team: Team;
}

export interface CodenamesState {
  cards: CodenamesCard[];
  phase: GamePhase;
  activeTeam: Team;
  startingTeam: Team;
  clue: ClueDTO | null;
  revealedThisTurn: number;
  winner: Team | null;
  finishReason: FinishReason;
  turn: number;
  timer: CodenamesTimer;
  pings: Record<string, PingMark>;
  turnLog: ClueDTO[];
}

export type CodenamesPublicCard = BoardCardDTO;

export interface CodenamesView {
  cards: CodenamesPublicCard[];
  phase: GamePhase;
  activeTeam: Team;
  clue: ClueDTO | null;
  revealedThisTurn: number;
  winner: Team | null;
  finishReason: FinishReason;
  turn: number;
  timer: CodenamesTimer;
  remaining: Record<Team, number>;
  pings: Record<string, string>;
  turnLog: ClueDTO[];
}

export type CodenamesAction =
  | { type: 'submit_clue'; word: string; count: ClueCount }
  | { type: 'cancel_clue' }
  | { type: 'toggle_ping'; cardId: string }
  | { type: 'reveal_card'; cardId: string }
  | { type: 'end_turn' };

export interface CreateGameOptions {
  words: readonly HyphenatedText[];
  seed: number;
  now: number;
  startingTeam?: Team;
  clueDurationMs?: number;
  guessDurationMs?: number;
}

export interface StepContext {
  now: number;
  clueDurationMs: number;
  guessDurationMs: number;
}

export type CodenamesErrorCode =
  | 'ERR_GAME_FINISHED'
  | 'ERR_NOT_YOUR_TURN'
  | 'ERR_INVALID_ACTION'
  | 'ERR_INVALID_CLUE'
  | 'ERR_CARD_NOT_FOUND'
  | 'ERR_CARD_REVEALED';
