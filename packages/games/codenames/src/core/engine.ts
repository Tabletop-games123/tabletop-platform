import { OTHER_TEAM } from './constants';
import { mulberry32, shuffled } from './prng';
import type {
  CardKind,
  ClueCount,
  CodenamesAction,
  CodenamesCard,
  CodenamesErrorCode,
  CodenamesState,
  CodenamesViewer,
  CreateGameOptions,
  StepContext,
  Team,
} from './types';

export const DEFAULT_CLUE_DURATION_MS = 90_000;
export const DEFAULT_GUESS_DURATION_MS = 90_000;
export const TIMER_GRACE_MS = 400;

export class CodenamesRuleError extends Error {
  readonly code: CodenamesErrorCode;

  constructor(code: CodenamesErrorCode) {
    super(code);
    this.name = 'CodenamesRuleError';
    this.code = code;
  }
}

function comparisonKey(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
}

export function isValidClue(word: string, _cards: readonly CodenamesCard[]): boolean {
  const normalized = word.normalize('NFKC').trim();
  const length = Array.from(normalized).length;
  return length >= 1 && length <= 64;
}

function isValidCount(count: ClueCount): boolean {
  return count === 'unlimited' || (Number.isInteger(count) && count >= 0 && count <= 9);
}

function timerFor(now: number, durationMs: number) {
  return { startedAt: now, endsAt: now + durationMs };
}

export function createGame(options: CreateGameOptions): CodenamesState {
  const uniqueWords = new Map<string, string>();

  for (const sourceWord of options.words) {
    const word = sourceWord.normalize('NFKC').trim();
    const length = Array.from(word).length;

    if (length < 1 || length > 15) {
      throw new Error(`Invalid board word length: ${word}`);
    }

    const key = comparisonKey(word);
    if (!uniqueWords.has(key)) {
      uniqueWords.set(key, word);
    }
  }

  if (uniqueWords.size < 25) {
    throw new Error('Codenames requires at least 25 unique words');
  }

  const random = mulberry32(options.seed);
  const words = shuffled([...uniqueWords.values()], random).slice(0, 25);
  const startingTeam = options.startingTeam ?? (random() < 0.5 ? 'red' : 'blue');
  const otherTeam = OTHER_TEAM[startingTeam];
  const kinds: CardKind[] = [
    ...Array.from({ length: 9 }, () => startingTeam),
    ...Array.from({ length: 8 }, () => otherTeam),
    ...Array.from({ length: 7 }, () => 'neutral' as const),
    'assassin',
  ];
  const cardKinds = shuffled(kinds, random);
  const cards = words.map((word, id): CodenamesCard => {
    const kind = cardKinds[id];

    if (!word || !kind) {
      throw new Error('Failed to create the board');
    }

    return { id, word, kind, revealed: false };
  });

  return {
    cards,
    phase: 'clue',
    activeTeam: startingTeam,
    startingTeam,
    clue: null,
    guessesRemaining: null,
    revealedThisTurn: 0,
    winner: null,
    finishReason: null,
    turn: 1,
    timer: timerFor(options.now, options.clueDurationMs ?? DEFAULT_CLUE_DURATION_MS),
    pings: {},
    turnLog: [],
  };
}

function appendReveal(state: CodenamesState, card: CodenamesCard): CodenamesState {
  const lastIndex = state.turnLog.length - 1;
  const turnLog = state.turnLog.map((record, index) =>
    index === lastIndex
      ? {
          ...record,
          revealed: [...record.revealed, { cardId: card.id, word: card.word, kind: card.kind }],
        }
      : record,
  );

  return { ...state, turnLog };
}

function assertRole(state: CodenamesState, actor: CodenamesViewer, role: 'captain' | 'operative'): void {
  if (state.phase === 'finished') {
    throw new CodenamesRuleError('ERR_GAME_FINISHED');
  }

  if (actor.role !== role || actor.team !== state.activeTeam) {
    throw new CodenamesRuleError('ERR_NOT_YOUR_TURN');
  }
}

function nextTurn(state: CodenamesState, context: StepContext): CodenamesState {
  return {
    ...state,
    phase: 'clue',
    activeTeam: OTHER_TEAM[state.activeTeam],
    clue: null,
    guessesRemaining: null,
    revealedThisTurn: 0,
    turn: state.turn + 1,
    timer: timerFor(context.now, context.clueDurationMs),
    pings: {},
  };
}

function finish(
  state: CodenamesState,
  cards: CodenamesCard[],
  winner: Team,
  reason: 'assassin' | 'all_words',
): CodenamesState {
  return {
    ...state,
    cards,
    phase: 'finished',
    winner,
    finishReason: reason,
    pings: {},
  };
}

function submitClue(
  state: CodenamesState,
  actor: CodenamesViewer,
  word: string,
  count: ClueCount,
  context: StepContext,
): CodenamesState {
  assertRole(state, actor, 'captain');

  if (state.phase !== 'clue') {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  if (!isValidCount(count) || !isValidClue(word, state.cards)) {
    throw new CodenamesRuleError('ERR_INVALID_CLUE');
  }

  const clue = { word: word.normalize('NFKC').trim(), count, team: state.activeTeam };

  return {
    ...state,
    phase: 'guess',
    clue,
    guessesRemaining: count === 'unlimited' || count === 0 ? null : count + 1,
    revealedThisTurn: 0,
    timer: timerFor(context.now, context.guessDurationMs),
    pings: {},
    turnLog: [...state.turnLog, { turn: state.turn, team: state.activeTeam, clue, revealed: [] }],
  };
}

function cancelClue(state: CodenamesState, actor: CodenamesViewer, context: StepContext): CodenamesState {
  assertRole(state, actor, 'captain');

  if (state.phase !== 'guess' || state.revealedThisTurn !== 0) {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  return {
    ...state,
    phase: 'clue',
    clue: null,
    guessesRemaining: null,
    timer: timerFor(context.now, context.clueDurationMs),
    pings: {},
    turnLog: state.turnLog.slice(0, -1),
  };
}

function togglePing(state: CodenamesState, actor: CodenamesViewer, cardId: number): CodenamesState {
  assertRole(state, actor, 'operative');

  if (state.phase !== 'guess') {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  const card = state.cards.find((candidate) => candidate.id === cardId);

  if (!card) {
    throw new CodenamesRuleError('ERR_CARD_NOT_FOUND');
  }

  if (card.revealed) {
    throw new CodenamesRuleError('ERR_CARD_REVEALED');
  }

  const pings = { ...state.pings };
  const existing = pings[actor.playerId];

  if (existing?.cardId === cardId) {
    delete pings[actor.playerId];
  } else if (actor.team) {
    pings[actor.playerId] = { cardId, team: actor.team };
  }

  return { ...state, pings };
}

function revealCard(
  state: CodenamesState,
  actor: CodenamesViewer,
  cardId: number,
  context: StepContext,
): CodenamesState {
  assertRole(state, actor, 'operative');

  if (state.phase !== 'guess') {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  const cardIndex = state.cards.findIndex((candidate) => candidate.id === cardId);
  const card = state.cards[cardIndex];

  if (!card) {
    throw new CodenamesRuleError('ERR_CARD_NOT_FOUND');
  }

  if (card.revealed) {
    throw new CodenamesRuleError('ERR_CARD_REVEALED');
  }

  const cards = state.cards.map((candidate, index) =>
    index === cardIndex ? { ...candidate, revealed: true } : candidate,
  );
  state = appendReveal({ ...state, cards }, card);

  if (card.kind === 'assassin') {
    return finish(state, cards, OTHER_TEAM[state.activeTeam], 'assassin');
  }

  const winningTeam = (['red', 'blue'] as const).find((team) =>
    cards.filter((candidate) => candidate.kind === team).every((candidate) => candidate.revealed),
  );

  if (winningTeam) {
    return finish(state, cards, winningTeam, 'all_words');
  }

  if (card.kind !== state.activeTeam) {
    return nextTurn({ ...state, cards }, context);
  }

  const guessesRemaining = state.guessesRemaining === null
    ? null
    : Math.max(0, state.guessesRemaining - 1);
  const nextState = {
    ...state,
    cards,
    guessesRemaining,
    revealedThisTurn: state.revealedThisTurn + 1,
    pings: {},
  };

  return guessesRemaining === 0 ? nextTurn(nextState, context) : nextState;
}

function endTurn(state: CodenamesState, actor: CodenamesViewer, context: StepContext): CodenamesState {
  assertRole(state, actor, 'operative');

  if (state.phase !== 'guess') {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  return nextTurn(state, context);
}

export function applyAction(
  state: CodenamesState,
  actor: CodenamesViewer,
  action: CodenamesAction,
  context: StepContext,
): CodenamesState {
  if (state.phase !== 'finished' && context.now > state.timer.endsAt + TIMER_GRACE_MS) {
    throw new CodenamesRuleError('ERR_NOT_YOUR_TURN');
  }

  switch (action.type) {
    case 'submit_clue':
      return submitClue(state, actor, action.word, action.count, context);
    case 'cancel_clue':
      return cancelClue(state, actor, context);
    case 'toggle_ping':
      return togglePing(state, actor, action.cardId);
    case 'reveal_card':
      return revealCard(state, actor, action.cardId, context);
    case 'end_turn':
      return endTurn(state, actor, context);
  }
}

export function expireTurn(state: CodenamesState, context: StepContext): CodenamesState {
  if (state.phase === 'finished' || context.now <= state.timer.endsAt + TIMER_GRACE_MS) {
    return state;
  }

  return nextTurn(state, context);
}
