export type Team = 'red' | 'blue';
export type CardKind = Team | 'neutral' | 'assassin';
export type PlayerRole = 'captain' | 'operative' | 'spectator';
export type GamePhase = 'clue' | 'guess' | 'finished';
export type ClueCount = number | 'unlimited';
export type FinishReason = 'assassin' | 'all_words' | null;

export interface CodenamesViewer {
  playerId: string;
  role: PlayerRole;
  team: Team | null;
}

export interface CodenamesCard {
  id: number;
  word: string;
  kind: CardKind;
  revealed: boolean;
}

export interface CodenamesClue {
  word: string;
  count: ClueCount;
  team: Team;
}

export interface CodenamesTimer {
  startedAt: number;
  endsAt: number;
}

export interface CodenamesTurnRecord {
  turn: number;
  team: Team;
  clue: CodenamesClue;
  revealed: { cardId: number; word: string; kind: CardKind }[];
}

export interface PingMark {
  cardId: number;
  team: Team;
}

export interface CodenamesState {
  cards: CodenamesCard[];
  phase: GamePhase;
  activeTeam: Team;
  startingTeam: Team;
  clue: CodenamesClue | null;
  guessesRemaining: number | null;
  revealedThisTurn: number;
  winner: Team | null;
  finishReason: FinishReason;
  turn: number;
  timer: CodenamesTimer;
  pings: Record<string, PingMark>;
  turnLog: CodenamesTurnRecord[];
}

export interface CodenamesPublicCard {
  id: number;
  word: string;
  kind: CardKind | null;
  revealed: boolean;
}

export interface CodenamesView {
  cards: CodenamesPublicCard[];
  phase: GamePhase;
  activeTeam: Team;
  clue: CodenamesClue | null;
  guessesRemaining: number | null;
  revealedThisTurn: number;
  winner: Team | null;
  finishReason: FinishReason;
  turn: number;
  timer: CodenamesTimer;
  remaining: Record<Team, number>;
  pings: Record<string, number>;
  turnLog: CodenamesTurnRecord[];
}

export type CodenamesAction =
  | { type: 'submit_clue'; word: string; count: ClueCount }
  | { type: 'cancel_clue' }
  | { type: 'toggle_ping'; cardId: number }
  | { type: 'reveal_card'; cardId: number }
  | { type: 'end_turn' };

export interface CreateGameOptions {
  words: string[];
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
