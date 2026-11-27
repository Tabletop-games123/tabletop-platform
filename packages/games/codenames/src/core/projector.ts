import { getEndTurnTimer, getPickTimers, getRemainingCounts, hasPendingDispute, isTimerPaused } from './engine';
import type { CodenamesState, CodenamesView, CodenamesViewer } from './types';

export function projectState(state: CodenamesState, viewer: CodenamesViewer): CodenamesView {
  const isHost = viewer.isHost === true;
  const showKey = viewer.role === 'captain' || state.phase === 'finished';
  const pings: Record<string, string> = {};

  if (viewer.team && viewer.role !== 'spectator' && state.phase !== 'finished') {
    for (const [playerId, ping] of Object.entries(state.pings)) {
      if (ping.team === viewer.team) {
        pings[playerId] = ping.cardId;
      }
    }
  }

  const canSeeBonusSelection =
    viewer.role === 'captain'
    && viewer.team !== null
    && state.pendingPenaltyBonusFor === viewer.team;

  const activeDispute = hasPendingDispute(state)
    ? state.disputes.find((dispute) => dispute.status === 'pending') ?? null
    : null;
  const visibleDisputes = isHost ? state.disputes : [];

  const visibleJournal = isHost
    ? state.journal
    : state.journal.filter((entry) => !entry.hostOnly);

  const visibleCue = state.lastCue && (!state.lastCue.hostOnly || isHost)
    ? { seq: state.lastCue.seq, kind: state.lastCue.kind }
    : null;

  const pickTimers =
    state.phase === 'guess' && !isTimerPaused(state.timer, state.phase)
      ? getPickTimers(state)
      : [];

  const canSeeTeamVotes =
    viewer.team === state.activeTeam
    && viewer.role !== 'spectator'
    && state.phase === 'guess';
  const endTurnVotes = canSeeTeamVotes
    ? Object.entries(state.endTurnVotes)
      .filter(([, vote]) => vote.team === state.activeTeam)
      .map(([playerId]) => playerId)
    : [];
  const endTurnTimer =
    canSeeTeamVotes && !isTimerPaused(state.timer, state.phase)
      ? getEndTurnTimer(state)
      : null;

  return {
    mode: state.mode,
    cards: state.cards.map((card) => ({
      id: card.id,
      text: card.text,
      revealed: card.revealed,
      ...(card.isBonus ? { isBonus: true } : {}),
      ...(showKey || card.revealed ? { role: card.role } : {}),
    })),
    phase: state.phase,
    activeTeam: state.activeTeam,
    startingTeam: state.startingTeam,
    clue: state.clue,
    revealedThisTurn: state.revealedThisTurn,
    winner: state.winner,
    finishReason: state.finishReason,
    turn: state.turn,
    noRandomGuess: state.noRandomGuess,
    timerConfig: state.timerConfig,
    timer: state.timer,
    remaining: getRemainingCounts(state.cards),
    pings,
    pickTimers,
    endTurnVotes,
    endTurnTimer,
    recentPingEvents: state.recentPingEvents,
    viewerOpponentPingReadyAt: state.opponentPingReadyAt[viewer.playerId] ?? 0,
    turnLog: state.turnLog,
    unattachedBonusPicks: state.unattachedBonusPicks,
    disputes: visibleDisputes,
    activeDispute: isHost ? activeDispute : null,
    disputeExpiresAt: activeDispute ? activeDispute.expiresAt : null,
    pendingPenaltyBonusFor: state.pendingPenaltyBonusFor,
    selectedBonusCardId: canSeeBonusSelection ? state.selectedBonusCardId : null,
    journal: visibleJournal,
    lastCue: visibleCue,
  };
}
