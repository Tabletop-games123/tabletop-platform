import type { GameMode, PlayerRole, Team, TimerConfigDTO } from '@tabletop/shared';

/** Аутентифицированный актор, сформированный Room Core из сессии. */
export interface GameActor {
  playerId: string;
  nickname: string;
  role: PlayerRole;
  team: Team | null;
  isHost: boolean;
  rolesLocked?: boolean;
  connectedPlayerIds?: readonly string[];
}

export interface GameStepContext {
  now: number;
  activeOperativeIds?: readonly string[];
  connectedPlayerIds?: readonly string[];
}

export interface GameCreateOptions {
  seed: number;
  now: number;
  mode: GameMode;
  packSlugs?: readonly string[];
  recentNorms?: readonly string[];
  usedNorms?: readonly string[];
  timerConfig: TimerConfigDTO;
  boardLayout?: { starting: number; second: number };
  initialCue?: 'game_reshuffled' | null;
  minCueSeq?: number;
}

export interface MatchFact {
  type: string;
  actorId: string | null;
  data: Record<string, string | number | boolean>;
}

export interface MatchResult {
  winner: string | null;
  reason: string | null;
}

export interface GameRuntime<TState = unknown, TView = unknown> {
  readonly id: string;
  readonly engineVersion: number;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  create(options: GameCreateOptions): TState;
  reshuffle(state: TState, context: { seed: number; now: number }): TState;
  skipTurn(state: TState, now: number): TState;
  apply(state: TState, actor: GameActor, action: unknown, context: GameStepContext): TState;
  expire(state: TState, context: GameStepContext): TState;
  project(state: TState, actor: GameActor): TView;
  nextWakeAt(state: TState, now: number): number | null;
  activeTeamOf(state: TState): string | null;
  isFinished(state: TState): boolean;
  result(state: TState): MatchResult | null;
  facts(state: TState): MatchFact[];
}
