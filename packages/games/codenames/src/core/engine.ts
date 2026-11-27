import { hyphenateText, sanitizeWord } from '../mocks/hyphenate.mock';
import { OTHER_TEAM } from './constants';
import { mulberry32, shuffled } from './prng';
import type {
  CardKind,
  ClueCount,
  ClueDTO,
  CodenamesAction,
  CodenamesCard,
  CodenamesErrorCode,
  CodenamesState,
  CodenamesViewer,
  CreateGameOptions,
  HyphenatedText,
  StepContext,
  Team,
} from './types';

export const DEFAULT_CLUE_DURATION_MS = 90_000;
export const DEFAULT_GUESS_DURATION_MS = 90_000;
export const TIMER_GRACE_MS = 400;
export const MAX_CLUE_LENGTH = 28;
export const MAX_BOARD_WORD_LENGTH = 40;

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

export function normalizeClueText(word: string): string {
  return word
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/(\p{M}{2})\p{M}+/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasClueCharacterSpam(word: string): boolean {
  return /(.)\1{4,}/u.test(normalizeClueText(word));
}

export function isValidClue(word: string): boolean {
  const normalized = normalizeClueText(word);
  const length = Array.from(normalized).length;
  return length >= 1
    && length <= MAX_CLUE_LENGTH
    && /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)?$/u.test(normalized)
    && !hasClueCharacterSpam(normalized);
}

function isValidCount(count: ClueCount, remainingTeamWords: number): boolean {
  return Number.isInteger(count) && count >= 0 && count <= remainingTeamWords;
}

function timerFor(now: number, durationMs: number) {
  return { startedAt: now, endsAt: now + durationMs };
}

export function createGame(options: CreateGameOptions): CodenamesState {
  const uniqueWords = new Map<string, HyphenatedText>();

  for (const sourceText of options.words) {
    const raw = sanitizeWord(sourceText.raw);
    const length = Array.from(raw).length;

    if (length < 1 || length > MAX_BOARD_WORD_LENGTH) {
      throw new Error(`Invalid board word length: ${raw}`);
    }

    const key = comparisonKey(raw);
    if (!uniqueWords.has(key)) {
      uniqueWords.set(key, raw === sourceText.raw ? sourceText : hyphenateText(raw));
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
  const cards = words.map((text, index): CodenamesCard => {
    const role = cardKinds[index];

    if (!text || !role) {
      throw new Error('Failed to create the board');
    }

    return { id: String(index), text, role, revealed: false };
  });

  return {
    cards,
    phase: 'clue',
    activeTeam: startingTeam,
    startingTeam,
    clue: null,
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
  const current = state.turnLog[lastIndex];

  if (!current) {
    return state;
  }

  const clue: ClueDTO = {
    ...current,
    picks: [...current.picks, { cardId: card.id, word: card.text.raw, role: card.role }],
  };

  return {
    ...state,
    clue,
    turnLog: state.turnLog.map((record, index) => index === lastIndex ? clue : record),
  };
}

function closeCurrentClue(turnLog: ClueDTO[]): ClueDTO[] {
  return turnLog.map((record) => record.isCurrent ? { ...record, isCurrent: false } : record);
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
    revealedThisTurn: 0,
    turn: state.turn + 1,
    timer: timerFor(context.now, context.clueDurationMs),
    pings: {},
    turnLog: closeCurrentClue(state.turnLog),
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
    clue: state.clue ? { ...state.clue, isCurrent: false } : null,
    winner,
    finishReason: reason,
    pings: {},
    turnLog: closeCurrentClue(state.turnLog),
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

  const remainingTeamWords = state.cards.filter(
    (card) => card.role === state.activeTeam && !card.revealed,
  ).length;

  if (!isValidCount(count, remainingTeamWords) || !isValidClue(word)) {
    throw new CodenamesRuleError('ERR_INVALID_CLUE');
  }

  const clue: ClueDTO = {
    id: `clue-${state.turn}`,
    team: state.activeTeam,
    clue: hyphenateText(normalizeClueText(word)),
    count,
    picks: [],
    isCurrent: true,
  };

  return {
    ...state,
    phase: 'guess',
    clue,
    revealedThisTurn: 0,
    timer: timerFor(context.now, context.guessDurationMs),
    pings: {},
    turnLog: [...closeCurrentClue(state.turnLog), clue],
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
    timer: timerFor(context.now, context.clueDurationMs),
    pings: {},
    turnLog: state.turnLog.slice(0, -1),
  };
}

function togglePing(state: CodenamesState, actor: CodenamesViewer, cardId: string): CodenamesState {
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
  cardId: string,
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

  if (card.role === 'assassin') {
    return finish(state, cards, OTHER_TEAM[state.activeTeam], 'assassin');
  }

  const winningTeam = (['red', 'blue'] as const).find((team) =>
    cards.filter((candidate) => candidate.role === team).every((candidate) => candidate.revealed),
  );

  if (winningTeam) {
    return finish(state, cards, winningTeam, 'all_words');
  }

  if (card.role !== state.activeTeam) {
    return nextTurn(state, context);
  }

  return {
    ...state,
    revealedThisTurn: state.revealedThisTurn + 1,
    pings: {},
  };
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
