import type { CodenamesState, CodenamesView, CodenamesViewer } from './types';

export function projectState(state: CodenamesState, viewer: CodenamesViewer): CodenamesView {
  const showKey = viewer.role === 'captain' || state.phase === 'finished';
  const pings: Record<string, string> = {};

  if (viewer.team && viewer.role !== 'spectator' && state.phase !== 'finished') {
    for (const [playerId, ping] of Object.entries(state.pings)) {
      if (ping.team === viewer.team) {
        pings[playerId] = ping.cardId;
      }
    }
  }

  return {
    cards: state.cards.map((card) => ({
      id: card.id,
      text: card.text,
      revealed: card.revealed,
      ...(showKey || card.revealed ? { role: card.role } : {}),
    })),
    phase: state.phase,
    activeTeam: state.activeTeam,
    clue: state.clue,
    revealedThisTurn: state.revealedThisTurn,
    winner: state.winner,
    finishReason: state.finishReason,
    turn: state.turn,
    timer: state.timer,
    remaining: {
      red: state.cards.filter((card) => card.role === 'red' && !card.revealed).length,
      blue: state.cards.filter((card) => card.role === 'blue' && !card.revealed).length,
    },
    pings,
    turnLog: state.turnLog,
  };
}
