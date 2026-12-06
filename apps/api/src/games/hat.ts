import {
  applyHatAction,
  createHatGame,
  expireHatTurn,
  HAT_TIMER_GRACE_MS,
  projectHatState,
  reshuffleHatWords,
  skipHatTurn,
  type HatAction,
  type HatState,
  type HatView,
  type HatViewer,
} from '@tabletop/game-hat/core';
import { HatActionSchema } from '@tabletop/shared';

import type {
  GameActor,
  GameCreateOptions,
  GameRuntime,
  GameStepContext,
  MatchFact,
  MatchResult,
} from './types';

function viewerOf(actor: GameActor): HatViewer {
  return {
    playerId: actor.playerId,
    isHost: actor.isHost,
    ...(actor.rolesLocked !== undefined ? { rolesLocked: actor.rolesLocked } : {}),
    ...(actor.connectedPlayerIds ? { connectedPlayerIds: actor.connectedPlayerIds } : {}),
  };
}

/** Тонкий адаптер чистого движка «Шляпа» под GameRuntime. */
export class HatRuntime implements GameRuntime<HatState, HatView> {
  readonly id = 'hat';
  readonly engineVersion = 1;
  readonly minPlayers = 1;
  readonly maxPlayers = 16;

  create(options: GameCreateOptions): HatState {
    return createHatGame({
      seed: options.seed,
      now: options.now,
      initialCue: options.initialCue ?? null,
      minCueSeq: options.minCueSeq ?? 1,
    });
  }

  reshuffle(state: HatState, context: { seed: number; now: number }): HatState {
    return reshuffleHatWords(state, {
      seed: context.seed,
      now: context.now,
    });
  }

  skipTurn(state: HatState, now: number): HatState {
    return skipHatTurn(state, { now });
  }

  apply(state: HatState, actor: GameActor, action: unknown, context: GameStepContext): HatState {
    const parsed = HatActionSchema.parse(action) as HatAction;
    const prepared: HatAction = parsed.type === 'hat_file_dispute'
      ? { ...parsed, filedByLabel: actor.nickname }
      : parsed;
    return applyHatAction(state, viewerOf(actor), prepared, {
      now: context.now,
      ...(context.connectedPlayerIds ? { connectedPlayerIds: context.connectedPlayerIds } : {}),
    });
  }

  expire(state: HatState, context: GameStepContext): HatState {
    return expireHatTurn(state, { now: context.now });
  }

  project(state: HatState, actor: GameActor): HatView {
    return projectHatState(state, viewerOf(actor));
  }

  nextWakeAt(state: HatState, _now: number): number | null {
    if (state.phase !== 'explaining' || state.timer.paused) {
      return null;
    }
    return state.timer.endsAt + HAT_TIMER_GRACE_MS;
  }

  activeTeamOf(state: HatState): string | null {
    return state.teams[state.activeTeamIndex]?.id ?? null;
  }

  isFinished(state: HatState): boolean {
    return state.phase === 'finished';
  }

  result(state: HatState): MatchResult | null {
    if (state.phase !== 'finished') {
      return null;
    }
    return { winner: state.winner, reason: state.finishReason };
  }

  facts(state: HatState): MatchFact[] {
    return state.journal.map((entry) => ({
      type: entry.code,
      actorId: null,
      data: entry.params,
    }));
  }
}

export const hatRuntime = new HatRuntime();
