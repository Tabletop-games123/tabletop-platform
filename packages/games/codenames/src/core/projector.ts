import type { CodenamesState, CodenamesView, CodenamesViewer } from './types';

export function projectState(state: CodenamesState, viewer: CodenamesViewer): CodenamesView {
  const showKey = viewer.role === 'captain' || state.phase === 'finished';
  const pings: Record<string, number> = {};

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
      word: card.word,
      revealed: card.revealed,
      kind: showKey || card.revealed ? card.kind : null,
    })),
    phase: state.phase,
    activeTeam: state.activeTeam,
    clue: state.clue,
    guessesRemaining: state.guessesRemaining,
    revealedThisTurn: state.revealedThisTurn,
    winner: state.winner,
    finishReason: state.finishReason,
    turn: state.turn,
    timer: state.timer,
    remaining: {
      red: state.cards.filter((card) => card.kind === 'red' && !card.revealed).length,
      blue: state.cards.filter((card) => card.kind === 'blue' && !card.revealed).length,
    },
    pings,
    turnLog: state.turnLog,
  };
}
