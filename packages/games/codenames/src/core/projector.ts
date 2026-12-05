import { CARD_LAYOUT } from './constants';
import { getEndTurnTimer, getPickTimers, getRemainingCounts, hasPendingDispute, isGamePaused } from './engine';
import type { CodenamesState, CodenamesView, CodenamesViewer } from './types';

export function projectState(state: CodenamesState, viewer: CodenamesViewer): CodenamesView {
  const isHost = viewer.isHost === true;
  const showKey = viewer.role === 'captain' || state.phase === 'finished';
  const pings: Record<string, string> = {};

  if (state.phase === 'guess') {
    for (const [playerId, ping] of Object.entries(state.pings)) {
      if (ping.team === state.activeTeam) {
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

  const canSeeTeamVotes =
    viewer.team === state.activeTeam
    && viewer.role !== 'spectator'
    && state.phase === 'guess';
  const pickTimers =
    canSeeTeamVotes && !isGamePaused(state.timer, state.phase)
      ? getPickTimers(state)
      : [];
  const endTurnVotes = state.phase === 'guess'
    ? Object.entries(state.endTurnVotes)
      .filter(([, vote]) => vote.team === state.activeTeam)
      .map(([playerId]) => playerId)
    : [];
  const endTurnTimer =
    canSeeTeamVotes && !isGamePaused(state.timer, state.phase)
      ? getEndTurnTimer(state)
      : null;

  const visiblePingEvents = state.recentPingEvents;

  const visibleTurnLog = isHost
    ? state.turnLog
    : state.turnLog.map((entry) => (
      entry.disputeStatus === 'pending'
        ? { ...entry, disputeStatus: 'none' as const }
        : entry
    ));

  const visibleTimer = isHost || !state.timer.pausedByDispute
    ? state.timer
    : { ...state.timer, pausedByDispute: false };

  return {
    mode: state.mode,
    boardLayout: state.boardLayout ?? { starting: CARD_LAYOUT.starting, second: CARD_LAYOUT.second },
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
    timerConfig: state.timerConfig,
    timer: visibleTimer,
    remaining: getRemainingCounts(state.cards),
    pings,
    pickTimers,
    endTurnVotes,
    endTurnTimer,
    recentPingEvents: visiblePingEvents,
    viewerOpponentPingReadyAt: state.opponentPingReadyAt[viewer.playerId] ?? 0,
    turnLog: visibleTurnLog,
    unattachedBonusPicks: state.unattachedBonusPicks,
    disputes: visibleDisputes,
    activeDispute: isHost ? activeDispute : null,
    disputeExpiresAt: isHost && activeDispute ? activeDispute.expiresAt : null,
    pendingPenaltyBonusFor: state.pendingPenaltyBonusFor,
    selectedBonusCardId: canSeeBonusSelection ? state.selectedBonusCardId : null,
    journal: visibleJournal,
    lastCue: visibleCue,
  };
}
