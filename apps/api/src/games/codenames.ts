import {
  applyAction,
  createGame,
  DEFAULT_PACK_SLUGS,
  loadWordPacks,
  expireTurn,
  getEndTurnTimer,
  getPickTimers,
  hasPendingDispute,
  isGamePaused,
  isTimerPaused,
  projectState,
  reshuffleWords,
  skipTurn as skipTurnCore,
} from '@tabletop/game-codenames/core';
import {
  PICK_FILL_MS,
  RECENT_PING_TTL_MS,
  TIMER_GRACE_MS,
} from '@tabletop/game-codenames/core';
import type {
  CodenamesAction,
  CodenamesState,
  CodenamesView,
  CodenamesViewer,
  TimerConfig,
} from '@tabletop/game-codenames/core';
import { GameActionSchema } from '@tabletop/shared';

import type {
  GameActor,
  GameCreateOptions,
  GameRuntime,
  GameStepContext,
  MatchFact,
  MatchResult,
} from './types';

function viewerOf(actor: GameActor): CodenamesViewer {
  return {
    playerId: actor.playerId,
    role: actor.role,
    team: actor.team,
    isHost: actor.isHost,
  };
}

function toEngineTimerConfig(config: GameCreateOptions['timerConfig']): TimerConfig {
  return {
    enabled: config.enabled,
    firstCaptainSeconds: config.firstCaptainSeconds,
    captainSeconds: config.captainSeconds,
    guessSeconds: config.guessSeconds,
    correctBonusSeconds: config.correctBonusSeconds,
  };
}

/** Тонкий адаптер чистого движка Codenames под GameRuntime. */
export class CodenamesRuntime implements GameRuntime<CodenamesState, CodenamesView> {
  readonly id = 'cluekeys';
  readonly engineVersion = 1;
  readonly minPlayers = 1;
  readonly maxPlayers = 12;

  create(options: GameCreateOptions): CodenamesState {
    return createGame({
      packs: loadWordPacks(options.packSlugs ?? DEFAULT_PACK_SLUGS),
      recentNorms: options.recentNorms ?? [],
      seed: options.seed,
      now: options.now,
      mode: options.mode,
      timerConfig: toEngineTimerConfig(options.timerConfig),
      ...(options.boardLayout ? { boardLayout: options.boardLayout } : {}),
      initialCue: options.initialCue ?? null,
      minCueSeq: options.minCueSeq ?? 1,
    });
  }

  reshuffle(state: CodenamesState, context: { seed: number; now: number }): CodenamesState {
    return reshuffleWords(state, {
      packs: loadWordPacks(state.packSlugs ?? DEFAULT_PACK_SLUGS),
      recentNorms: state.recentNorms ?? [],
      seed: context.seed,
      now: context.now,
    });
  }

  skipTurn(state: CodenamesState, now: number): CodenamesState {
    return skipTurnCore(state, { now });
  }

  apply(state: CodenamesState, actor: GameActor, action: unknown, context: GameStepContext): CodenamesState {
    const parsed = GameActionSchema.parse(action) as CodenamesAction;
    const prepared: CodenamesAction = parsed.type === 'file_dispute'
      ? { ...parsed, filedByLabel: actor.nickname }
      : parsed;

    return applyAction(state, viewerOf(actor), prepared, {
      now: context.now,
      ...(context.activeOperativeIds ? { activeOperativeIds: context.activeOperativeIds } : {}),
    });
  }

  expire(state: CodenamesState, context: GameStepContext): CodenamesState {
    return expireTurn(state, {
      now: context.now,
      ...(context.activeOperativeIds ? { activeOperativeIds: context.activeOperativeIds } : {}),
    });
  }

  project(state: CodenamesState, actor: GameActor): CodenamesView {
    return projectState(state, viewerOf(actor));
  }

  nextWakeAt(state: CodenamesState, now: number): number | null {
    if (state.phase === 'finished') {
      return null;
    }

    const candidates: number[] = [];

    if (hasPendingDispute(state)) {
      const dispute = state.disputes.find((entry) => entry.status === 'pending');
      if (dispute) {
        candidates.push(dispute.expiresAt + TIMER_GRACE_MS);
      }
    }

    if (state.phase === 'guess' && !isGamePaused(state.timer, state.phase)) {
      for (const pick of getPickTimers(state)) {
        if (pick.activeStartTimes.length >= pick.teamSize) {
          candidates.push(Math.max(...pick.activeStartTimes) + PICK_FILL_MS);
        }
      }
      const endTurn = getEndTurnTimer(state);
      if (endTurn && endTurn.activeStartTimes.length >= endTurn.teamSize) {
        candidates.push(Math.max(...endTurn.activeStartTimes) + PICK_FILL_MS);
      }
    }

    if (!isTimerPaused(state.timer, state.phase) && state.timer.enabled && state.timer.stage !== 'off' && !state.timer.markHoldAfterPause) {
      candidates.push(state.timer.endsAt + TIMER_GRACE_MS);
    }

    if (state.recentPingEvents.length > 0) {
      const oldest = Math.min(...state.recentPingEvents.map((event) => event.createdAt));
      candidates.push(oldest + RECENT_PING_TTL_MS + 50);
    }

    const future = candidates.filter((value) => value > now);
    return future.length > 0 ? Math.min(...future) : null;
  }

  activeTeamOf(state: CodenamesState): string | null {
    return state.activeTeam;
  }

  isFinished(state: CodenamesState): boolean {
    return state.phase === 'finished';
  }

  result(state: CodenamesState): MatchResult | null {
    if (state.phase !== 'finished') {
      return null;
    }
    return { winner: state.winner, reason: state.finishReason };
  }

  facts(state: CodenamesState): MatchFact[] {
    return state.journal.map((entry) => ({
      type: entry.code,
      actorId: null,
      data: entry.params,
    }));
  }
}

export const codenamesRuntime = new CodenamesRuntime();
