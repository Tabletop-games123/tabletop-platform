import { hyphenateText, sanitizeWord } from './hyphenate';
import {
  CARD_LAYOUT,
  CLUE_EDIT_GRACE_MS,
  DEFAULT_TIMER_CONFIG,
  DISPUTE_TIMEOUT_MS,
  MAX_BOARD_WORD_LENGTH,
  MAX_CLUE_LENGTH,
  OPPONENT_PING_COOLDOWN_MS,
  OTHER_TEAM,
  PICK_FILL_MS,
  RECENT_PING_TTL_MS,
  TIMER_GRACE_MS,
} from './constants';
import { generateBoard, pushRecentNorms } from './generator';
import type { GenerationMode } from './generator';
import { mulberry32, shuffled } from './prng';
import type { CluekeysWord, WordPack } from './word-packs';
import type {
  BoardLayoutConfig,
  CardKind,
  CardPickTimer,
  CardPingEvent,
  ClueCount,
  ClueDTO,
  CodenamesAction,
  CodenamesCard,
  CodenamesDispute,
  CodenamesErrorCode,
  CodenamesJournalEntry,
  CodenamesState,
  CodenamesTimer,
  CodenamesViewer,
  CreateGameOptions,
  CueKind,
  EndTurnTimer,
  GameMode,
  HyphenatedText,
  JournalEntryCode,
  PickedWordDTO,
  ReshuffleWordsOptions,
  StepContext,
  Team,
  TimerConfig,
} from './types';

const PAUSE_MARK_HOLD_THRESHOLD_MS = 5_000;

export class CodenamesRuleError extends Error {
  readonly code: CodenamesErrorCode;

  constructor(code: CodenamesErrorCode) {
    super(code);
    this.name = 'CodenamesRuleError';
    this.code = code;
  }
}

export function normalizeBoardLayout(raw?: Partial<BoardLayoutConfig> | null): BoardLayoutConfig {
  const startingRaw = Number(raw?.starting);
  const secondRaw = Number(raw?.second);
  const starting = Number.isInteger(startingRaw) && startingRaw >= 1 && startingRaw <= 23
    ? startingRaw
    : CARD_LAYOUT.starting;
  const second = Number.isInteger(secondRaw) && secondRaw >= 1 && secondRaw <= 23
    ? secondRaw
    : CARD_LAYOUT.second;
  if (starting + second > 24) {
    return { starting: CARD_LAYOUT.starting, second: CARD_LAYOUT.second };
  }
  return { starting, second };
}

export function normalizeTimerConfig(raw?: Partial<TimerConfig>): TimerConfig {
  const positiveOr = (val: unknown, fallback: number, allowZero: boolean): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) {
      return fallback;
    }
    const floored = Math.floor(n);
    if (allowZero ? floored < 0 : floored < 1) {
      return fallback;
    }
    return floored;
  };

  return {
    enabled: raw?.enabled !== false,
    firstCaptainSeconds: positiveOr(raw?.firstCaptainSeconds, DEFAULT_TIMER_CONFIG.firstCaptainSeconds, false),
    captainSeconds: positiveOr(raw?.captainSeconds, DEFAULT_TIMER_CONFIG.captainSeconds, false),
    guessSeconds: positiveOr(raw?.guessSeconds, DEFAULT_TIMER_CONFIG.guessSeconds, false),
    correctBonusSeconds: positiveOr(raw?.correctBonusSeconds, DEFAULT_TIMER_CONFIG.correctBonusSeconds, true),
  };
}

function comparisonKey(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[\u0300\u0301]/g, '')
    .trim()
    .toLocaleLowerCase('ru-RU')
    .replaceAll('ё', 'е');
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

export function wordLengthWithoutStress(word: string): number {
  return Array.from(word.replace(/[\u0300\u0301]/g, '')).length;
}

export function hasClueCharacterSpam(word: string): boolean {
  return /(.)\1{4,}/u.test(normalizeClueText(word));
}

export function isValidClue(word: string, mode: GameMode = 'casual'): boolean {
  const clean = normalizeClueText(word);
  if (!clean || /\s/.test(clean)) {
    return false;
  }
  const len = wordLengthWithoutStress(clean);
  if (len < 1 || len > MAX_CLUE_LENGTH) {
    return false;
  }
  if (/\d/.test(clean) || hasClueCharacterSpam(clean)) {
    return false;
  }
  if (mode === 'advanced') {
    return /^[а-яА-ЯёЁa-zA-Z\u0301\u0300]+$/u.test(clean);
  }
  return /^[а-яА-ЯёЁa-zA-Z\-\u0301\u0300]+$/u.test(clean)
    && !clean.startsWith('-')
    && !clean.endsWith('-')
    && !clean.includes('--');
}

export function getRemainingCounts(cards: readonly CodenamesCard[]): Record<Team, number> {
  let red = 0;
  let blue = 0;
  for (const card of cards) {
    if (!card.revealed) {
      if (card.role === 'red') {
        red += 1;
      } else if (card.role === 'blue') {
        blue += 1;
      }
    }
  }
  return { red, blue };
}

export function isGamePaused(timer: CodenamesTimer, phase: CodenamesState['phase']): boolean {
  return phase === 'finished' || timer.manualPaused || timer.pausedByDispute;
}

function hasActiveTeamMarks(state: CodenamesState): boolean {
  for (const ping of Object.values(state.pings)) {
    if (ping.team === state.activeTeam) {
      return true;
    }
  }
  for (const vote of Object.values(state.endTurnVotes)) {
    if (vote.team === state.activeTeam) {
      return true;
    }
  }
  return false;
}

function isMarkHoldActive(state: CodenamesState): boolean {
  return state.phase === 'guess'
    && state.timer.enabled
    && state.timer.stage === 'guessers'
    && state.timer.markHoldAfterPause === true
    && hasActiveTeamMarks(state);
}

type TimeoutVoteResult =
  | { kind: 'none' }
  | { kind: 'tie' }
  | { kind: 'end_turn' }
  | { kind: 'card'; cardId: string };

function resolveMajorityMarkOnTimeout(state: CodenamesState): TimeoutVoteResult {
  const counts = new Map<string, number>();
  for (const ping of Object.values(state.pings)) {
    if (ping.team === state.activeTeam) {
      counts.set(ping.cardId, (counts.get(ping.cardId) ?? 0) + 1);
    }
  }
  let endTurnCount = 0;
  for (const vote of Object.values(state.endTurnVotes)) {
    if (vote.team === state.activeTeam) {
      endTurnCount += 1;
    }
  }

  let bestCardId: string | null = null;
  let bestCount = 0;
  let isTie = false;

  for (const [cardId, count] of counts.entries()) {
    if (count > bestCount) {
      bestCardId = cardId;
      bestCount = count;
      isTie = false;
    } else if (count === bestCount) {
      isTie = true;
    }
  }

  if (endTurnCount > 0) {
    if (endTurnCount > bestCount) {
      return { kind: 'end_turn' };
    }
    if (endTurnCount === bestCount) {
      isTie = true;
    }
  }

  if (bestCount === 0) {
    return { kind: 'none' };
  }
  if (isTie) {
    return { kind: 'tie' };
  }
  return bestCardId ? { kind: 'card', cardId: bestCardId } : { kind: 'none' };
}

export function isTimerPaused(timer: CodenamesTimer, phase: CodenamesState['phase']): boolean {
  return isGamePaused(timer, phase) || !timer.enabled || timer.stage === 'off';
}

export function getRemainingTimerMs(timer: CodenamesTimer, now: number): number {
  if (!timer.enabled || timer.stage === 'off') {
    return 0;
  }
  if (timer.pausedRemainingMs !== null) {
    return Math.max(0, timer.pausedRemainingMs);
  }
  return Math.max(0, timer.endsAt - now);
}

export function getEditGraceRemainingMs(clue: ClueDTO, now: number): number {
  if (clue.captainEdited) {
    return 0;
  }
  if (clue.editRemainingGraceMs !== null) {
    return Math.max(0, clue.editRemainingGraceMs);
  }
  return Math.max(0, clue.editExpiresAt - now);
}

export function hasPendingDispute(state: CodenamesState): boolean {
  return state.disputes.some((dispute) => dispute.status === 'pending');
}

function isLatestClueOfTeam(state: CodenamesState, clueId: string): boolean {
  const record = state.turnLog.find((entry) => entry.id === clueId);
  if (!record) {
    return false;
  }
  for (let i = state.turnLog.length - 1; i >= 0; i -= 1) {
    if (state.turnLog[i]?.team === record.team) {
      return state.turnLog[i]?.id === record.id;
    }
  }
  return false;
}

export function isClueDisputable(state: CodenamesState, clueId: string): boolean {
  if (state.phase === 'finished' || hasPendingDispute(state)) {
    return false;
  }
  const record = state.turnLog.find((entry) => entry.id === clueId);
  if (!record || record.isPass || record.disputeStatus !== 'none') {
    return false;
  }
  return isLatestClueOfTeam(state, clueId);
}

function syntheticPack(words: readonly HyphenatedText[]): WordPack {
  const unique = new Map<string, CluekeysWord>();
  for (const sourceText of words) {
    const raw = sanitizeWord(sourceText.raw);
    if (raw.length < 1 || Array.from(raw).length > MAX_BOARD_WORD_LENGTH) {
      throw new Error(`Invalid board word length: ${raw}`);
    }
    const norm = raw.toLocaleLowerCase('ru-RU').replaceAll('ё', 'е');
    if (!unique.has(norm)) {
      unique.set(norm, {
        raw,
        norm,
        group: norm,
        category: 'abstract',
        cluster: null,
        polysemy: false,
        ipm: 0,
        zipf: 0,
        range: 0,
        dispersion: 0,
        modern: false,
        wfLemmaZipf: 0,
        naftalin: 0,
        wiktSenses: 0,
      });
    }
  }
  return {
    slug: 'custom',
    gameId: 'cluekeys',
    version: 1,
    language: 'ru',
    title: 'Custom',
    source: 'legacy words',
    filterRule: '',
    count: unique.size,
    words: [...unique.values()],
  };
}

function resolvePacks(
  packs: readonly WordPack[] | undefined,
  words: readonly HyphenatedText[] | undefined,
): WordPack[] {
  if (packs && packs.length > 0) return [...packs];
  if (!words || words.length < 25) {
    throw new Error('Codenames requires at least 25 unique words');
  }
  return [syntheticPack(words)];
}

function buildCards(
  packs: readonly WordPack[],
  generationMode: GenerationMode,
  seed: number,
  startingTeam: Team,
  recentNorms: readonly string[],
  usedNorms: readonly string[],
  boardLayout: BoardLayoutConfig,
): { cards: CodenamesCard[]; recentNorms: string[]; usedNorms: string[] } {
  const generated = generateBoard({
    packs,
    mode: generationMode,
    startingTeam,
    layout: boardLayout,
    recentNorms: usedNorms.length > 0 ? usedNorms : recentNorms,
    seed: seed ^ 0x9e3779b9,
  });
  const cards = generated.board.map((cell, index): CodenamesCard => ({
    id: String(index),
    text: hyphenateText(cell.word.raw),
    role: cell.role,
    revealed: false,
    revealedBy: null,
    isBonus: false,
  }));
  const norms = generated.board.map((cell) => cell.word.norm);
  return {
    cards,
    recentNorms: pushRecentNorms(recentNorms, norms),
    usedNorms: pushRecentNorms(usedNorms, norms, 2_000),
  };
}

function makeInitialTimer(now: number, config: TimerConfig): CodenamesTimer {
  if (!config.enabled) {
    return {
      enabled: false,
      stage: 'off',
      isFirstCaptainTurn: true,
      startedAt: now,
      endsAt: now,
      pausedRemainingMs: null,
      manualPaused: false,
      pausedByDispute: false,
    };
  }

  return {
    enabled: true,
    stage: 'captain',
    isFirstCaptainTurn: true,
    startedAt: now,
    endsAt: now + config.firstCaptainSeconds * 1000,
    pausedRemainingMs: null,
    manualPaused: false,
    pausedByDispute: false,
  };
}

function appendJournal(
  state: CodenamesState,
  ts: number,
  code: JournalEntryCode,
  params: Record<string, string | number | boolean> = {},
  hostOnly = false,
): CodenamesState {
  const entry: CodenamesJournalEntry = {
    id: state.nextIds.journal,
    ts,
    code,
    params,
    ...(hostOnly ? { hostOnly: true } : {}),
  };

  return {
    ...state,
    journal: [entry, ...state.journal],
    nextIds: { ...state.nextIds, journal: state.nextIds.journal + 1 },
  };
}

function withCue(state: CodenamesState, kind: CueKind, hostOnly = false): CodenamesState {
  const seq = state.nextIds.cue;
  return {
    ...state,
    nextIds: { ...state.nextIds, cue: seq + 1 },
    lastCue: { seq, kind, hostOnly },
  };
}

function syncPauseState(state: CodenamesState, now: number): CodenamesState {
  const shouldPause = state.phase === 'finished' || state.timer.manualPaused || state.timer.pausedByDispute;

  let nextTimer = state.timer;
  if (state.timer.enabled && state.timer.stage !== 'off') {
    if (shouldPause && state.timer.pausedRemainingMs === null) {
      nextTimer = {
        ...state.timer,
        pausedRemainingMs: Math.max(0, state.timer.endsAt - now),
      };
    } else if (!shouldPause && state.timer.pausedRemainingMs !== null) {
      nextTimer = {
        ...state.timer,
        startedAt: now,
        endsAt: now + state.timer.pausedRemainingMs,
        pausedRemainingMs: null,
      };
    }
  }

  let nextClue = state.clue;
  let nextTurnLog = state.turnLog;
  if (nextClue && !nextClue.captainEdited) {
    if (shouldPause && nextClue.editRemainingGraceMs === null) {
      const rem = Math.max(0, nextClue.editExpiresAt - now);
      nextClue = { ...nextClue, editRemainingGraceMs: rem };
    } else if (!shouldPause && nextClue.editRemainingGraceMs !== null) {
      nextClue = {
        ...nextClue,
        editExpiresAt: now + nextClue.editRemainingGraceMs,
        editRemainingGraceMs: null,
      };
    }

    if (nextClue !== state.clue) {
      const clueSnapshot = nextClue;
      nextTurnLog = state.turnLog.map((record) =>
        record.id === clueSnapshot.id ? clueSnapshot : record,
      );
    }
  }

  let refreshedPings = state.pings;
  let refreshedEndTurnVotes = state.endTurnVotes;
  if (!shouldPause && state.timer.pausedRemainingMs !== null) {
    refreshedPings = refreshMarkTimestamps(state.pings, now);
    refreshedEndTurnVotes = refreshMarkTimestamps(state.endTurnVotes, now);
  }

  return {
    ...state,
    timer: nextTimer,
    clue: nextClue,
    turnLog: nextTurnLog,
    pings: refreshedPings,
    endTurnVotes: refreshedEndTurnVotes,
  };
}

function refreshMarkTimestamps<T extends { selectedAt: number }>(
  marks: Record<string, T>,
  now: number,
): Record<string, T> {
  const nextMarks: Record<string, T> = {};
  for (const [playerId, mark] of Object.entries(marks)) {
    nextMarks[playerId] = { ...mark, selectedAt: now };
  }
  return nextMarks;
}

function syncActiveOperatives(state: CodenamesState, context: StepContext): CodenamesState {
  if (!context.activeOperativeIds) {
    return state;
  }

  const allowed = new Set(context.activeOperativeIds);
  const nextCount = Math.max(1, context.activeOperativeIds.length);
  let changed = nextCount !== state.activeOperativeCount;

  const nextVotes: typeof state.endTurnVotes = {};
  for (const [playerId, vote] of Object.entries(state.endTurnVotes)) {
    if (vote.team === state.activeTeam && allowed.has(playerId)) {
      nextVotes[playerId] = vote;
    } else {
      changed = true;
    }
  }

  const nextPings: typeof state.pings = {};
  for (const [playerId, ping] of Object.entries(state.pings)) {
    if (ping.team !== state.activeTeam || allowed.has(playerId)) {
      nextPings[playerId] = ping;
    } else {
      changed = true;
    }
  }

  if (!changed) {
    return state;
  }

  return {
    ...state,
    activeOperativeCount: nextCount,
    endTurnVotes: nextVotes,
    pings: nextPings,
  };
}

export function getEndTurnTimer(state: CodenamesState): EndTurnTimer | null {
  const activeStartTimes: number[] = [];
  for (const vote of Object.values(state.endTurnVotes)) {
    if (vote.team === state.activeTeam) {
      activeStartTimes.push(vote.selectedAt);
    }
  }
  if (activeStartTimes.length === 0) {
    return null;
  }
  return {
    activeStartTimes,
    teamSize: Math.max(1, state.activeOperativeCount),
  };
}

export function getPickTimers(state: CodenamesState): CardPickTimer[] {
  const byCard = new Map<string, number[]>();
  for (const ping of Object.values(state.pings)) {
    if (ping.team !== state.activeTeam) {
      continue;
    }
    const list = byCard.get(ping.cardId);
    if (list) {
      list.push(ping.selectedAt);
    } else {
      byCard.set(ping.cardId, [ping.selectedAt]);
    }
  }
  const teamSize = Math.max(1, state.activeOperativeCount);
  return Array.from(byCard.entries()).map(([cardId, activeStartTimes]) => ({
    cardId,
    activeStartTimes,
    teamSize,
  }));
}

function expireActiveGrace(state: CodenamesState, now: number): CodenamesState {
  if (!state.clue) {
    return state;
  }
  const expiredClue: ClueDTO = {
    ...state.clue,
    editExpiresAt: now,
    editRemainingGraceMs: 0,
  };
  return {
    ...state,
    clue: expiredClue,
    turnLog: state.turnLog.map((record) =>
      record.id === expiredClue.id ? expiredClue : record,
    ),
  };
}

function closeCurrentClues(turnLog: readonly ClueDTO[]): ClueDTO[] {
  return turnLog.map((record) => (record.isCurrent ? { ...record, isCurrent: false } : record));
}

export function createGame(options: CreateGameOptions): CodenamesState {
  const mode: GameMode = options.mode === 'advanced' ? 'advanced' : 'casual';
  const timerConfig = normalizeTimerConfig(options.timerConfig);
  const boardLayout = normalizeBoardLayout(options.boardLayout);
  const random = mulberry32(options.seed);
  const startingTeam: Team = options.startingTeam ?? (random() < 0.5 ? 'red' : 'blue');
  const generationMode = mode;
  const packs = resolvePacks(options.packs, options.words);
  const generated = buildCards(
    packs,
    generationMode,
    options.seed,
    startingTeam,
    options.recentNorms ?? [],
    options.usedNorms ?? options.recentNorms ?? [],
    boardLayout,
  );

  const baseState: CodenamesState = {
    mode,
    packSlugs: packs.map((pack) => pack.slug),
    recentNorms: generated.recentNorms,
    usedNorms: generated.usedNorms,
    boardLayout,
    cards: generated.cards,
    phase: 'clue',
    activeTeam: startingTeam,
    startingTeam,
    clue: null,
    revealedThisTurn: 0,
    winner: null,
    finishReason: null,
    turn: 1,
    timerConfig,
    timer: makeInitialTimer(options.now, timerConfig),
    pings: {},
    endTurnVotes: {},
    activeOperativeCount: 1,
    opponentPingReadyAt: {},
    recentPingEvents: [],
    turnLog: [],
    unattachedBonusPicks: [],
    disputes: [],
    pendingPenaltyBonusFor: null,
    selectedBonusCardId: null,
    journal: [],
    nextIds: { clue: 1, dispute: 1, journal: 1, cue: Math.max(1, options.minCueSeq ?? 1), ping: 1 },
    lastCue: null,
  };

  const created = appendJournal(baseState, options.now, 'GAME_CREATED', {
    mode,
    startingTeam,
  });
  return options.initialCue ? withCue(created, options.initialCue) : created;
}

export function reshuffleWords(state: CodenamesState, options: ReshuffleWordsOptions): CodenamesState {
  const random = mulberry32(options.seed);
  const startingTeam: Team = options.startingTeam ?? (random() < 0.5 ? 'red' : 'blue');
  const generationMode = state.mode;
  const boardLayout = normalizeBoardLayout(options.boardLayout ?? state.boardLayout);
  const packs = resolvePacks(options.packs, options.words ?? state.cards.map((card) => card.text));
  const generated = buildCards(
    packs,
    generationMode,
    options.seed,
    startingTeam,
    options.recentNorms ?? state.recentNorms ?? [],
    options.usedNorms ?? state.usedNorms ?? state.recentNorms ?? [],
    boardLayout,
  );

  const resetState: CodenamesState = {
    ...state,
    boardLayout,
    cards: generated.cards,
    packSlugs: packs.map((pack) => pack.slug),
    recentNorms: generated.recentNorms,
    usedNorms: generated.usedNorms,
    phase: 'clue',
    activeTeam: startingTeam,
    startingTeam,
    clue: null,
    revealedThisTurn: 0,
    winner: null,
    finishReason: null,
    turn: 1,
    timer: makeInitialTimer(options.now, state.timerConfig),
    pings: {},
    endTurnVotes: {},
    opponentPingReadyAt: {},
    recentPingEvents: [],
    turnLog: [],
    unattachedBonusPicks: [],
    disputes: [],
    pendingPenaltyBonusFor: null,
    selectedBonusCardId: null,
  };

  return withCue(
    appendJournal(resetState, options.now, 'WORDS_RESHUFFLED', {
      mode: state.mode,
      startingTeam,
    }),
    'game_reshuffled',
  );
}

function validateClueTokens(
  state: CodenamesState,
  team: Team,
  rawWord: string,
  count: ClueCount,
  maxCountOverride?: number,
): { word: string; count: number } {
  const word = normalizeClueText(rawWord);

  if (!word || /\s/.test(word)) {
    throw new CodenamesRuleError('ERR_CLUE_FORMAT');
  }

  if (/\d/.test(word)) {
    throw new CodenamesRuleError('ERR_CLUE_HAS_DIGITS');
  }

  if (hasClueCharacterSpam(word)) {
    throw new CodenamesRuleError('ERR_CLUE_SPAM');
  }

  if (wordLengthWithoutStress(word) > MAX_CLUE_LENGTH) {
    throw new CodenamesRuleError('ERR_CLUE_TOO_LONG');
  }

  if (state.mode === 'advanced') {
    if (word.includes('-')) {
      throw new CodenamesRuleError('ERR_CLUE_HYPHEN_ADVANCED');
    }
    if (!/^[а-яА-ЯёЁa-zA-Z\u0301\u0300]+$/u.test(word)) {
      throw new CodenamesRuleError('ERR_CLUE_INVALID_CHARS');
    }
  } else if (
    !/^[а-яА-ЯёЁa-zA-Z\-\u0301\u0300]+$/u.test(word)
    || word.startsWith('-')
    || word.endsWith('-')
    || word.includes('--')
  ) {
    throw new CodenamesRuleError('ERR_CLUE_INVALID_CHARS');
  }

  const remaining = getRemainingCounts(state.cards)[team];
  const maxAllowed = maxCountOverride ?? remaining;
  if (!Number.isInteger(count) || count < 0 || count > maxAllowed) {
    throw new CodenamesRuleError('ERR_CLUE_COUNT_RANGE');
  }

  const normalizedClue = comparisonKey(word);
  for (const card of state.cards) {
    if (!card.revealed && comparisonKey(card.text.raw) === normalizedClue) {
      throw new CodenamesRuleError('ERR_CLUE_MATCHES_BOARD');
    }
  }

  return { word, count };
}

function assertRole(state: CodenamesState, actor: CodenamesViewer, role: 'captain' | 'operative'): void {
  if (state.phase === 'finished') {
    throw new CodenamesRuleError('ERR_GAME_FINISHED');
  }
  if (actor.role !== role || actor.team !== state.activeTeam) {
    throw new CodenamesRuleError('ERR_NOT_YOUR_TURN');
  }
}

function transitionToNextCaptain(state: CodenamesState, atMs: number, nextTeam?: Team): CodenamesState {
  const targetTeam = nextTeam ?? OTHER_TEAM[state.activeTeam];
  const nextTimer: CodenamesTimer = state.timerConfig.enabled
    ? {
        enabled: true,
        stage: 'captain',
        isFirstCaptainTurn: false,
        startedAt: atMs,
        endsAt: atMs + state.timerConfig.captainSeconds * 1000,
        pausedRemainingMs: state.timer.manualPaused || state.timer.pausedByDispute
          ? state.timerConfig.captainSeconds * 1000
          : null,
        manualPaused: state.timer.manualPaused,
        pausedByDispute: state.timer.pausedByDispute,
      }
    : {
        ...state.timer,
        enabled: false,
        stage: 'off',
        isFirstCaptainTurn: false,
        pausedRemainingMs: null,
      };

  return {
    ...state,
    phase: 'clue',
    activeTeam: targetTeam,
    clue: null,
    revealedThisTurn: 0,
    turn: state.turn + 1,
    timer: nextTimer,
    pings: {},
    endTurnVotes: {},
    turnLog: closeCurrentClues(state.turnLog),
  };
}

function expireOldDisputes(state: CodenamesState, now: number): CodenamesState {
  let nextState = state;
  let changed = false;

  const updatedDisputes = nextState.disputes.map((dispute) => {
    if (dispute.status === 'pending' && !isLatestClueOfTeam(nextState, dispute.clueId)) {
      changed = true;
      return { ...dispute, status: 'expired' as const };
    }
    return dispute;
  });

  if (!changed) {
    return nextState;
  }

  const expiredIds = new Set(
    updatedDisputes
      .filter((d, idx) => d.status === 'expired' && nextState.disputes[idx]?.status === 'pending')
      .map((d) => d.clueId),
  );

  const updatedTurnLog = nextState.turnLog.map((record) =>
    expiredIds.has(record.id) ? { ...record, disputeStatus: 'expired' as const } : record,
  );

  const stillPending = updatedDisputes.some((d) => d.status === 'pending');

  nextState = {
    ...nextState,
    disputes: updatedDisputes,
    turnLog: updatedTurnLog,
    timer: {
      ...nextState.timer,
      pausedByDispute: stillPending,
    },
  };

  for (const d of updatedDisputes) {
    if (expiredIds.has(d.clueId)) {
      nextState = appendJournal(nextState, now, 'DISPUTE_EXPIRED', {
        clueWord: d.clueWord,
        clueCount: d.clueCount,
      });
    }
  }

  return syncPauseState(nextState, now);
}

function finishGame(
  state: CodenamesState,
  cards: CodenamesCard[],
  winner: Team,
  reason: 'assassin' | 'all_words' | 'bonus_card',
  now: number,
  cueKind: CueKind,
): CodenamesState {
  const paused = syncPauseState(
    {
      ...state,
      cards,
      phase: 'finished',
      clue: state.clue ? { ...state.clue, isCurrent: false } : null,
      winner,
      finishReason: reason,
      pendingPenaltyBonusFor: null,
      selectedBonusCardId: null,
      pings: {},
      endTurnVotes: {},
      turnLog: closeCurrentClues(state.turnLog),
    },
    now,
  );

  return withCue(
    appendJournal(paused, now, 'GAME_WON', { winner, reason }),
    cueKind,
  );
}

function submitClue(
  state: CodenamesState,
  actor: CodenamesViewer,
  rawWord: string,
  count: ClueCount,
  context: StepContext,
): CodenamesState {
  assertRole(state, actor, 'captain');

  if (state.phase !== 'clue') {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  const { word, count: validCount } = validateClueTokens(state, state.activeTeam, rawWord, count);

  const clearedPrevTurnLog = closeCurrentClues(state.turnLog).map((record) => ({
    ...record,
    editExpiresAt: context.now,
    editRemainingGraceMs: 0,
  }));

  const clueSeq = state.nextIds.clue;
  const clueId = `clue-${clueSeq}`;
  const clueTurn = state.turnLog.length + 1;
  const paused = state.timer.manualPaused || state.timer.pausedByDispute;

  const bonusPicks = state.unattachedBonusPicks.filter((pick) => pick.role === state.activeTeam);
  const remainingUnattached = state.unattachedBonusPicks.filter(
    (pick) => !bonusPicks.some((used) => used.cardId === pick.cardId),
  );

  const clue: ClueDTO = {
    id: clueId,
    turn: clueTurn,
    team: state.activeTeam,
    clue: hyphenateText(word),
    count: validCount,
    picks: [],
    bonusPicks,
    isCurrent: true,
    submittedAt: context.now,
    editExpiresAt: context.now + CLUE_EDIT_GRACE_MS,
    editRemainingGraceMs: paused ? CLUE_EDIT_GRACE_MS : null,
    captainEdited: false,
    editedByHost: false,
    disputeStatus: 'none',
  };

  let nextTimer = state.timer;
  if (state.timerConfig.enabled) {
    if (state.timer.stage === 'guessers_waiting_clue') {
      nextTimer = {
        ...state.timer,
        stage: 'guessers',
        isFirstCaptainTurn: false,
      };
    } else {
      const guessMs = state.timerConfig.guessSeconds * 1000;
      nextTimer = {
        ...state.timer,
        stage: 'guessers',
        isFirstCaptainTurn: false,
        startedAt: context.now,
        endsAt: context.now + guessMs,
        pausedRemainingMs: paused ? guessMs : null,
      };
    }
  }

  const nextState: CodenamesState = {
    ...state,
    phase: 'guess',
    clue,
    revealedThisTurn: 0,
    timer: nextTimer,
    pings: {},
    endTurnVotes: {},
    turnLog: [...clearedPrevTurnLog, clue],
    unattachedBonusPicks: remainingUnattached,
    nextIds: { ...state.nextIds, clue: clueSeq + 1 },
  };

  return withCue(expireOldDisputes(nextState, context.now), 'clue_submitted');
}

function passClueTurn(state: CodenamesState, actor: CodenamesViewer, context: StepContext): CodenamesState {
  assertRole(state, actor, 'captain');
  if (state.phase !== 'clue') {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  const clearedPrevTurnLog = closeCurrentClues(state.turnLog).map((record) => ({
    ...record,
    editExpiresAt: context.now,
    editRemainingGraceMs: 0,
  }));

  const clueSeq = state.nextIds.clue;
  const clueId = `clue-${clueSeq}`;
  const clueTurn = state.turnLog.length + 1;
  const bonusPicks = state.unattachedBonusPicks.filter((pick) => pick.role === state.activeTeam);
  const remainingUnattached = state.unattachedBonusPicks.filter(
    (pick) => !bonusPicks.some((used) => used.cardId === pick.cardId),
  );

  const paused = isGamePaused(state.timer, state.phase);
  const passRecord: ClueDTO = {
    id: clueId,
    turn: clueTurn,
    team: state.activeTeam,
    clue: hyphenateText('ПРОПУСК ХОДА'),
    count: 0,
    isPass: true,
    picks: [],
    bonusPicks,
    isCurrent: true,
    submittedAt: context.now,
    editExpiresAt: context.now,
    editRemainingGraceMs: 0,
    captainEdited: true,
    editedByHost: false,
    disputeStatus: 'none',
  };

  let nextTimer = state.timer;
  if (state.timerConfig.enabled) {
    if (state.timer.stage === 'guessers_waiting_clue') {
      nextTimer = {
        ...state.timer,
        stage: 'guessers',
        isFirstCaptainTurn: false,
      };
    } else {
      const guessMs = state.timerConfig.guessSeconds * 1000;
      nextTimer = {
        ...state.timer,
        stage: 'guessers',
        isFirstCaptainTurn: false,
        startedAt: context.now,
        endsAt: context.now + guessMs,
        pausedRemainingMs: paused ? guessMs : null,
      };
    }
  }

  const nextState: CodenamesState = {
    ...state,
    phase: 'guess',
    clue: passRecord,
    revealedThisTurn: 0,
    timer: nextTimer,
    pings: {},
    endTurnVotes: {},
    turnLog: [...clearedPrevTurnLog, passRecord],
    unattachedBonusPicks: remainingUnattached,
    nextIds: { ...state.nextIds, clue: clueSeq + 1 },
  };

  return withCue(expireOldDisputes(nextState, context.now), 'clue_submitted');
}

function captainEditClue(
  state: CodenamesState,
  actor: CodenamesViewer,
  clueId: string,
  rawWord: string,
  count: ClueCount,
  context: StepContext,
): CodenamesState {
  assertRole(state, actor, 'captain');

  if (state.phase !== 'guess' || !state.clue || state.clue.id !== clueId) {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  if (state.revealedThisTurn > 0) {
    throw new CodenamesRuleError('ERR_EDIT_AFTER_REVEAL');
  }

  if (state.clue.captainEdited) {
    throw new CodenamesRuleError('ERR_EDIT_ALREADY_USED');
  }

  if (getEditGraceRemainingMs(state.clue, context.now) <= 0) {
    throw new CodenamesRuleError('ERR_EDIT_WINDOW_EXPIRED');
  }

  const { word, count: validCount } = validateClueTokens(state, state.clue.team, rawWord, count);

  const updatedClue: ClueDTO = {
    ...state.clue,
    clue: hyphenateText(word),
    count: validCount,
    captainEdited: true,
    editExpiresAt: context.now,
    editRemainingGraceMs: 0,
  };

  const updatedTurnLog = state.turnLog.map((record) =>
    record.id === clueId ? updatedClue : record,
  );

  const updatedDisputes = state.disputes.map((dispute) =>
    dispute.clueId === clueId ? { ...dispute, clueWord: word, clueCount: validCount } : dispute,
  );

  return withCue(
    {
      ...state,
      clue: updatedClue,
      turnLog: updatedTurnLog,
      disputes: updatedDisputes,
    },
    'captain_clue_edited',
  );
}

function hostEditClue(
  state: CodenamesState,
  actor: CodenamesViewer,
  clueId: string,
  rawWord: string,
  count: ClueCount,
  context: StepContext,
): CodenamesState {
  if (!actor.isHost) {
    throw new CodenamesRuleError('ERR_HOST_ONLY');
  }
  if (state.phase === 'finished') {
    throw new CodenamesRuleError('ERR_GAME_FINISHED');
  }

  const recordIndex = state.turnLog.findIndex((record) => record.id === clueId);
  const record = state.turnLog[recordIndex];
  if (!record || record.isPass) {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  let latestTeamClueIndex = -1;
  for (let i = state.turnLog.length - 1; i >= 0; i -= 1) {
    if (state.turnLog[i]?.team === record.team) {
      latestTeamClueIndex = i;
      break;
    }
  }
  if (recordIndex !== latestTeamClueIndex) {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  const currentRemaining = getRemainingCounts(state.cards)[record.team];
  let ownRevealedFromRecord = 0;
  for (let i = recordIndex; i < state.turnLog.length; i++) {
    const rec = state.turnLog[i];
    if (!rec) {
      continue;
    }
    for (const hit of rec.picks) {
      if (hit.role === record.team) {
        ownRevealedFromRecord += 1;
      }
    }
    for (const bonus of rec.bonusPicks) {
      if (bonus.role === record.team) {
        ownRevealedFromRecord += 1;
      }
    }
  }
  const boardLayout = normalizeBoardLayout(state.boardLayout);
  const maxAllowed = Math.min(Math.max(boardLayout.starting, boardLayout.second), currentRemaining + ownRevealedFromRecord);

  const { word, count: validCount } = validateClueTokens(state, record.team, rawWord, count, maxAllowed);
  const oldWord = record.clue.raw;
  const oldCount = record.count;
  const withinGrace = getEditGraceRemainingMs(record, context.now) > 0;

  const updatedClue: ClueDTO = {
    ...record,
    clue: hyphenateText(word),
    count: validCount,
    editedByHost: true,
  };

  const updatedTurnLog = state.turnLog.map((entry) =>
    entry.id === clueId ? updatedClue : entry,
  );

  const updatedDisputes = state.disputes.map((dispute) =>
    dispute.clueId === clueId ? { ...dispute, clueWord: word, clueCount: validCount } : dispute,
  );

  const nextState: CodenamesState = {
    ...state,
    clue: state.clue?.id === clueId ? updatedClue : state.clue,
    turnLog: updatedTurnLog,
    disputes: updatedDisputes,
  };

  return withCue(
    appendJournal(nextState, context.now, 'HOST_CLUE_EDITED', {
      team: record.team,
      oldWord,
      oldCount,
      newWord: word,
      newCount: validCount,
      withinGrace,
    }),
    'host_clue_edited',
  );
}

function appendPingEvent(
  state: CodenamesState,
  event: Omit<CardPingEvent, 'id'>,
): CodenamesState {
  const pingId = state.nextIds.ping;
  const fresh = state.recentPingEvents.filter(
    (entry) => event.createdAt - entry.createdAt <= RECENT_PING_TTL_MS,
  );
  const nextEvent: CardPingEvent = { ...event, id: `ping-${pingId}` };
  return {
    ...state,
    recentPingEvents: [...fresh.slice(-19), nextEvent],
    nextIds: { ...state.nextIds, ping: pingId + 1 },
  };
}

function togglePing(
  state: CodenamesState,
  actor: CodenamesViewer,
  cardId: string,
  context: StepContext,
): CodenamesState {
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

  const synced = syncActiveOperatives(state, context);
  const pings = { ...synced.pings };
  const existing = pings[actor.playerId];
  let addedMark = false;
  if (existing?.cardId === cardId) {
    delete pings[actor.playerId];
  } else if (actor.team) {
    pings[actor.playerId] = { cardId, team: actor.team, selectedAt: context.now };
    addedMark = true;
  }

  let endTurnVotes = synced.endTurnVotes;
  if (addedMark && endTurnVotes[actor.playerId]) {
    endTurnVotes = { ...endTurnVotes };
    delete endTurnVotes[actor.playerId];
  }

  let nextState: CodenamesState = {
    ...synced,
    pings,
    endTurnVotes,
  };

  if (nextState.timer.markHoldAfterPause && !hasActiveTeamMarks(nextState)) {
    nextState = {
      ...nextState,
      timer: { ...nextState.timer, markHoldAfterPause: false },
    };
    const graceMs = context.graceMs ?? TIMER_GRACE_MS;
    if (!isTimerPaused(nextState.timer, nextState.phase) && context.now > nextState.timer.endsAt + graceMs) {
      return expireTurn(nextState, context);
    }
  }

  if (addedMark && actor.team) {
    nextState = appendPingEvent(nextState, {
      cardId,
      playerId: actor.playerId,
      team: actor.team,
      isOpponent: false,
      createdAt: context.now,
    });
  }

  return nextState;
}

function pingCard(
  state: CodenamesState,
  actor: CodenamesViewer,
  cardId: string,
  context: StepContext,
): CodenamesState {
  if (state.phase === 'finished') {
    throw new CodenamesRuleError('ERR_GAME_FINISHED');
  }
  if (actor.role !== 'operative' || !actor.team) {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }
  if (actor.team === state.activeTeam) {
    if (state.phase === 'clue') {
      const card = state.cards.find((candidate) => candidate.id === cardId);
      if (!card) {
        throw new CodenamesRuleError('ERR_CARD_NOT_FOUND');
      }
      if (card.revealed) {
        throw new CodenamesRuleError('ERR_CARD_REVEALED');
      }
      return appendPingEvent(state, {
        cardId,
        playerId: actor.playerId,
        team: actor.team,
        isOpponent: false,
        createdAt: context.now,
      });
    }
    return togglePing(state, actor, cardId, context);
  }

  const card = state.cards.find((candidate) => candidate.id === cardId);
  if (!card) {
    throw new CodenamesRuleError('ERR_CARD_NOT_FOUND');
  }
  if (card.revealed) {
    throw new CodenamesRuleError('ERR_CARD_REVEALED');
  }

  const readyAt = state.opponentPingReadyAt[actor.playerId] ?? 0;
  if (readyAt > context.now) {
    throw new CodenamesRuleError('ERR_PING_COOLDOWN');
  }

  return appendPingEvent(
    {
      ...state,
      opponentPingReadyAt: {
        ...state.opponentPingReadyAt,
        [actor.playerId]: context.now + OPPONENT_PING_COOLDOWN_MS,
      },
    },
    {
      cardId,
      playerId: actor.playerId,
      team: actor.team,
      isOpponent: true,
      createdAt: context.now,
    },
  );
}

function revealCardById(
  state: CodenamesState,
  cardId: string,
  context: StepContext,
): CodenamesState {
  const cardIndex = state.cards.findIndex((candidate) => candidate.id === cardId);
  const card = state.cards[cardIndex];
  if (!card) {
    throw new CodenamesRuleError('ERR_CARD_NOT_FOUND');
  }
  if (card.revealed) {
    throw new CodenamesRuleError('ERR_CARD_REVEALED');
  }

  let nextState = expireActiveGrace(state, context.now);

  const cards = nextState.cards.map((candidate, index) =>
    index === cardIndex
      ? { ...candidate, revealed: true, revealedBy: nextState.activeTeam }
      : candidate,
  );

  const pick: PickedWordDTO = {
    cardId: card.id,
    word: card.text.raw,
    role: card.role,
  };

  const lastIndex = nextState.turnLog.length - 1;
  const lastRecord = nextState.turnLog[lastIndex];
  const updatedCurrent: ClueDTO | null = lastRecord
    ? { ...lastRecord, picks: [...lastRecord.picks, pick] }
    : nextState.clue;
  const turnLog = nextState.turnLog.map((record, index) =>
    index === lastIndex && updatedCurrent ? updatedCurrent : record,
  );

  nextState = {
    ...nextState,
    cards,
    clue: updatedCurrent,
    turnLog,
    endTurnVotes: {},
  };

  if (card.role === 'assassin') {
    return finishGame(nextState, cards, OTHER_TEAM[nextState.activeTeam], 'assassin', context.now, 'card_assassin');
  }

  const winningTeam = (['red', 'blue'] as const).find((team) =>
    cards.filter((candidate) => candidate.role === team).every((candidate) => candidate.revealed),
  );

  if (winningTeam) {
    return finishGame(nextState, cards, winningTeam, 'all_words', context.now, 'game_won');
  }

  if (card.role !== nextState.activeTeam) {
    const missCue: CueKind = card.role === 'neutral' ? 'card_neutral' : 'card_enemy';
    return withCue(transitionToNextCaptain(nextState, context.now), missCue);
  }

  let nextTimer = nextState.timer;
  if (nextTimer.markHoldAfterPause) {
    nextTimer = { ...nextTimer, markHoldAfterPause: false };
  }
  if (nextState.timerConfig.enabled && nextState.timerConfig.correctBonusSeconds > 0 && nextTimer.stage === 'guessers') {
    const bonusMs = nextState.timerConfig.correctBonusSeconds * 1000;
    if (nextTimer.pausedRemainingMs !== null) {
      nextTimer = {
        ...nextTimer,
        pausedRemainingMs: nextTimer.pausedRemainingMs + bonusMs,
      };
    } else {
      nextTimer = {
        ...nextTimer,
        endsAt: Math.max(nextTimer.endsAt, context.now) + bonusMs,
      };
    }
  }

  return withCue(
    {
      ...nextState,
      revealedThisTurn: nextState.revealedThisTurn + 1,
      timer: nextTimer,
      pings: {},
    },
    'card_own',
  );
}

function revealCard(
  state: CodenamesState,
  actor: CodenamesViewer,
  cardId: string,
  context: StepContext,
): CodenamesState {
  if (
    state.phase === 'clue'
    && state.timer.stage === 'guessers_waiting_clue'
    && actor.role === 'operative'
    && actor.team === state.activeTeam
  ) {
    throw new CodenamesRuleError('ERR_WAITING_CLUE_OVERTIME');
  }

  assertRole(state, actor, 'operative');

  if (state.phase !== 'guess') {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  return revealCardById(state, cardId, context);
}

function endTurn(state: CodenamesState, actor: CodenamesViewer, context: StepContext): CodenamesState {
  assertRole(state, actor, 'operative');

  if (state.phase !== 'guess') {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }

  const synced = syncActiveOperatives(state, context);
  const endTurnVotes = { ...synced.endTurnVotes };
  let pings = synced.pings;
  if (endTurnVotes[actor.playerId]) {
    delete endTurnVotes[actor.playerId];
  } else if (actor.team) {
    endTurnVotes[actor.playerId] = { team: actor.team, selectedAt: context.now };
    if (pings[actor.playerId]) {
      pings = { ...pings };
      delete pings[actor.playerId];
    }
  }

  let nextState: CodenamesState = {
    ...synced,
    pings,
    endTurnVotes,
  };

  if (nextState.timer.markHoldAfterPause && !hasActiveTeamMarks(nextState)) {
    nextState = {
      ...nextState,
      timer: { ...nextState.timer, markHoldAfterPause: false },
    };
    const graceMs = context.graceMs ?? TIMER_GRACE_MS;
    if (!isTimerPaused(nextState.timer, nextState.phase) && context.now > nextState.timer.endsAt + graceMs) {
      return expireTurn(nextState, context);
    }
  }

  return nextState;
}

function toggleTimerPause(state: CodenamesState, actor: CodenamesViewer, context: StepContext): CodenamesState {
  if (!actor.isHost) {
    throw new CodenamesRuleError('ERR_HOST_ONLY');
  }
  if (!state.timerConfig.enabled || state.timer.stage === 'off') {
    throw new CodenamesRuleError('ERR_TIMER_DISABLED');
  }
  if (state.phase === 'finished') {
    throw new CodenamesRuleError('ERR_GAME_FINISHED');
  }

  const nextManualPaused = !state.timer.manualPaused;
  const remainingMs = state.timer.pausedRemainingMs ?? Math.max(0, state.timer.endsAt - context.now);
  let markHoldAfterPause = state.timer.markHoldAfterPause ?? false;
  if (
    state.phase === 'guess'
    && state.timer.stage === 'guessers'
    && remainingMs <= PAUSE_MARK_HOLD_THRESHOLD_MS
    && hasActiveTeamMarks(state)
  ) {
    markHoldAfterPause = true;
  } else if (!nextManualPaused && !hasActiveTeamMarks(state)) {
    markHoldAfterPause = false;
  }

  const nextState = syncPauseState(
    {
      ...state,
      timer: {
        ...state.timer,
        manualPaused: nextManualPaused,
        markHoldAfterPause,
      },
    },
    context.now,
  );
  return appendJournal(
    nextState,
    context.now,
    nextManualPaused ? 'TIMER_PAUSED' : 'TIMER_RESUMED',
    {},
  );
}

function fileDispute(
  state: CodenamesState,
  actor: CodenamesViewer,
  clueId: string,
  rawReason: string,
  filedByLabel: string | undefined,
  context: StepContext,
): CodenamesState {
  if (state.phase === 'finished') {
    throw new CodenamesRuleError('ERR_GAME_FINISHED');
  }
  if (actor.role === 'spectator') {
    throw new CodenamesRuleError('ERR_INVALID_ACTION');
  }
  if (hasPendingDispute(state)) {
    throw new CodenamesRuleError('ERR_DISPUTE_PENDING');
  }
  if (!isClueDisputable(state, clueId)) {
    throw new CodenamesRuleError('ERR_DISPUTE_UNAVAILABLE');
  }

  const record = state.turnLog.find((entry) => entry.id === clueId);
  if (!record) {
    throw new CodenamesRuleError('ERR_DISPUTE_UNAVAILABLE');
  }

  const disputeId = state.nextIds.dispute;
  const dispute: CodenamesDispute = {
    id: disputeId,
    clueId: record.id,
    clueTurn: record.turn,
    clueTeam: record.team,
    clueWord: record.clue.raw,
    clueCount: record.count,
    filedByPlayerId: actor.playerId,
    filedByLabel: filedByLabel?.trim() || actor.playerId,
    reason: rawReason.trim().slice(0, 200),
    status: 'pending',
    createdAt: context.now,
    expiresAt: context.now + DISPUTE_TIMEOUT_MS,
  };

  const updatedTurnLog = state.turnLog.map((entry) =>
    entry.id === clueId ? { ...entry, disputeStatus: 'pending' as const } : entry,
  );

  const paused = syncPauseState(
    {
      ...state,
      disputes: [...state.disputes, dispute],
      turnLog: updatedTurnLog,
      clue: state.clue?.id === clueId ? { ...state.clue, disputeStatus: 'pending' as const } : state.clue,
      timer: {
        ...state.timer,
        pausedByDispute: true,
      },
      nextIds: { ...state.nextIds, dispute: disputeId + 1 },
    },
    context.now,
  );

  return withCue(
    appendJournal(
      paused,
      context.now,
      'DISPUTE_FILED',
      {
        clueWord: dispute.clueWord,
        clueCount: dispute.clueCount,
        clueTeam: dispute.clueTeam,
        filedByLabel: dispute.filedByLabel,
      },
      true,
    ),
    'dispute_filed',
    true,
  );
}

function resolveDispute(
  state: CodenamesState,
  actor: CodenamesViewer,
  disputeId: number,
  uphold: boolean,
  context: StepContext,
): CodenamesState {
  if (!actor.isHost) {
    throw new CodenamesRuleError('ERR_HOST_ONLY');
  }
  if (state.phase === 'finished') {
    throw new CodenamesRuleError('ERR_GAME_FINISHED');
  }

  const dispute = state.disputes.find((d) => d.id === disputeId);
  if (!dispute) {
    throw new CodenamesRuleError('ERR_DISPUTE_NOT_FOUND');
  }
  if (dispute.status === 'expired') {
    throw new CodenamesRuleError('ERR_DISPUTE_EXPIRED');
  }
  if (dispute.status !== 'pending') {
    throw new CodenamesRuleError('ERR_DISPUTE_ALREADY_RESOLVED');
  }
  if (!isLatestClueOfTeam(state, dispute.clueId)) {
    throw new CodenamesRuleError('ERR_DISPUTE_EXPIRED');
  }

  const newStatus = uphold ? ('upheld' as const) : ('rejected' as const);
  const updatedDisputes = state.disputes.map((d) => (d.id === disputeId ? { ...d, status: newStatus } : d));
  const updatedTurnLog = state.turnLog.map((entry) =>
    entry.id === dispute.clueId ? { ...entry, disputeStatus: newStatus } : entry,
  );
  const stillPending = updatedDisputes.some((d) => d.status === 'pending');

  let nextState = syncPauseState(
    {
      ...state,
      disputes: updatedDisputes,
      turnLog: updatedTurnLog,
      clue: state.clue?.id === dispute.clueId ? { ...state.clue, disputeStatus: newStatus } : state.clue,
      timer: {
        ...state.timer,
        pausedByDispute: stillPending,
      },
    },
    context.now,
  );

  if (!uphold) {
    return withCue(
      appendJournal(nextState, context.now, 'DISPUTE_REJECTED', {
        clueWord: dispute.clueWord,
        clueCount: dispute.clueCount,
      }),
      'dispute_rejected',
    );
  }

  const violatingTeam = dispute.clueTeam;
  const beneficiaryTeam = OTHER_TEAM[violatingTeam];

  if (nextState.activeTeam === violatingTeam) {
    nextState = transitionToNextCaptain(nextState, context.now, beneficiaryTeam);
  }

  nextState = {
    ...nextState,
    pendingPenaltyBonusFor: beneficiaryTeam,
    selectedBonusCardId: null,
  };

  return withCue(
    appendJournal(nextState, context.now, 'DISPUTE_UPHELD', {
      clueWord: dispute.clueWord,
      clueCount: dispute.clueCount,
      violatingTeam,
      beneficiaryTeam,
    }),
    'dispute_upheld',
  );
}

function selectBonusCard(
  state: CodenamesState,
  actor: CodenamesViewer,
  cardId: string,
): CodenamesState {
  if (state.phase === 'finished') {
    throw new CodenamesRuleError('ERR_GAME_FINISHED');
  }
  if (actor.role !== 'captain' || !actor.team || state.pendingPenaltyBonusFor !== actor.team) {
    throw new CodenamesRuleError('ERR_BONUS_UNAVAILABLE');
  }

  const card = state.cards.find((candidate) => candidate.id === cardId);
  if (!card) {
    throw new CodenamesRuleError('ERR_CARD_NOT_FOUND');
  }
  if (card.revealed) {
    throw new CodenamesRuleError('ERR_CARD_REVEALED');
  }
  if (card.role !== actor.team) {
    throw new CodenamesRuleError('ERR_BONUS_WRONG_COLOR');
  }

  return {
    ...state,
    selectedBonusCardId: state.selectedBonusCardId === cardId ? null : cardId,
  };
}

function confirmBonusReveal(
  state: CodenamesState,
  actor: CodenamesViewer,
  context: StepContext,
): CodenamesState {
  if (state.phase === 'finished') {
    throw new CodenamesRuleError('ERR_GAME_FINISHED');
  }
  if (actor.role !== 'captain' || !actor.team || state.pendingPenaltyBonusFor !== actor.team) {
    throw new CodenamesRuleError('ERR_BONUS_UNAVAILABLE');
  }
  if (state.selectedBonusCardId === null) {
    throw new CodenamesRuleError('ERR_BONUS_NOT_SELECTED');
  }

  const cardIndex = state.cards.findIndex((candidate) => candidate.id === state.selectedBonusCardId);
  const card = state.cards[cardIndex];
  if (!card || card.revealed) {
    throw new CodenamesRuleError('ERR_CARD_REVEALED');
  }
  if (card.role !== actor.team) {
    throw new CodenamesRuleError('ERR_BONUS_WRONG_COLOR');
  }

  const cards = state.cards.map((candidate, index) =>
    index === cardIndex
      ? { ...candidate, revealed: true, revealedBy: 'bonus' as const, isBonus: true }
      : candidate,
  );

  const bonusHit: PickedWordDTO = {
    cardId: card.id,
    word: card.text.raw,
    role: card.role,
    isBonus: true,
  };

  let turnLog = state.turnLog;
  let clue = state.clue;
  let unattachedBonusPicks = state.unattachedBonusPicks;

  if (state.clue && state.clue.team === actor.team && state.phase === 'guess') {
    const activeClueId = state.clue.id;
    clue = { ...state.clue, bonusPicks: [...state.clue.bonusPicks, bonusHit] };
    turnLog = state.turnLog.map((record) =>
      record.id === activeClueId ? { ...record, bonusPicks: [...record.bonusPicks, bonusHit] } : record,
    );
  } else {
    unattachedBonusPicks = [...state.unattachedBonusPicks, bonusHit];
  }

  const nextState = appendJournal(
    {
      ...state,
      cards,
      clue,
      turnLog,
      unattachedBonusPicks,
      pendingPenaltyBonusFor: null,
      selectedBonusCardId: null,
    },
    context.now,
    'BONUS_REVEALED',
    { team: actor.team, word: card.text.raw },
  );

  const allTeamRevealed = cards
    .filter((candidate) => candidate.role === actor.team)
    .every((candidate) => candidate.revealed);

  if (allTeamRevealed) {
    return finishGame(nextState, cards, actor.team, 'bonus_card', context.now, 'game_won');
  }

  return withCue(nextState, 'bonus_revealed');
}

function expirePendingDisputes(state: CodenamesState, now: number, graceMs: number): CodenamesState {
  if (state.phase === 'finished') {
    return state;
  }

  const overdue = state.disputes.filter(
    (dispute) => dispute.status === 'pending' && now >= dispute.expiresAt + graceMs,
  );
  if (overdue.length === 0) {
    return state;
  }

  const overdueIds = new Set(overdue.map((dispute) => dispute.id));
  const overdueClueIds = new Set(overdue.map((dispute) => dispute.clueId));
  const resumeAt = Math.max(...overdue.map((dispute) => dispute.expiresAt));

  const updatedDisputes = state.disputes.map((dispute) =>
    overdueIds.has(dispute.id) ? { ...dispute, status: 'rejected' as const } : dispute,
  );
  const updatedTurnLog = state.turnLog.map((record) =>
    overdueClueIds.has(record.id) ? { ...record, disputeStatus: 'rejected' as const } : record,
  );
  const stillPending = updatedDisputes.some((dispute) => dispute.status === 'pending');

  let nextState = syncPauseState(
    {
      ...state,
      disputes: updatedDisputes,
      turnLog: updatedTurnLog,
      clue: state.clue && overdueClueIds.has(state.clue.id)
        ? { ...state.clue, disputeStatus: 'rejected' as const }
        : state.clue,
      timer: {
        ...state.timer,
        pausedByDispute: stillPending,
      },
    },
    resumeAt,
  );

  for (const dispute of overdue) {
    nextState = appendJournal(nextState, resumeAt, 'DISPUTE_AUTO_REJECTED', {
      clueWord: dispute.clueWord,
      clueCount: dispute.clueCount,
    });
  }

  return withCue(nextState, 'dispute_rejected');
}

export function skipTurn(state: CodenamesState, context: StepContext): CodenamesState {
  if (state.phase === 'finished') {
    return state;
  }
  return transitionToNextCaptain(state, context.now);
}

export function expireTurn(state: CodenamesState, context: StepContext): CodenamesState {
  const graceMs = context.graceMs ?? TIMER_GRACE_MS;
  let nextState = syncActiveOperatives(
    expirePendingDisputes(state, context.now, graceMs),
    context,
  );

  const freshPings = nextState.recentPingEvents.filter(
    (event) => context.now - event.createdAt <= RECENT_PING_TTL_MS,
  );
  if (freshPings.length !== nextState.recentPingEvents.length) {
    nextState = { ...nextState, recentPingEvents: freshPings };
  }

  if (isGamePaused(nextState.timer, nextState.phase)) {
    return nextState;
  }

  if (nextState.phase === 'guess') {
    const timers = getPickTimers(nextState);
    const completedPick = timers.find(
      (entry) => entry.activeStartTimes.length >= entry.teamSize,
    );
    const revealAt = completedPick
      ? Math.max(...completedPick.activeStartTimes) + PICK_FILL_MS
      : Infinity;

    const endTurnTimer = getEndTurnTimer(nextState);
    const endTurnCompleted = endTurnTimer !== null && endTurnTimer.activeStartTimes.length >= endTurnTimer.teamSize;
    const endTurnAt = endTurnCompleted
      ? Math.max(...endTurnTimer.activeStartTimes) + PICK_FILL_MS
      : Infinity;

    const canTriggerBeforeTimeout = (atMs: number) =>
      context.now >= atMs
      && (
        !nextState.timer.enabled
        || nextState.timer.stage === 'off'
        || atMs <= nextState.timer.endsAt + graceMs
        || isMarkHoldActive(nextState)
      );

    if (endTurnAt < revealAt && canTriggerBeforeTimeout(endTurnAt)) {
      nextState = withCue(
        transitionToNextCaptain(expireActiveGrace(nextState, endTurnAt), endTurnAt),
        'turn_passed',
      );
    } else if (completedPick && canTriggerBeforeTimeout(revealAt)) {
      nextState = revealCardById(nextState, completedPick.cardId, { ...context, now: revealAt });
      if (isTimerPaused(nextState.timer, nextState.phase)) {
        return nextState;
      }
    }
  }

  while (
    nextState.phase !== 'finished'
    && nextState.timer.enabled
    && nextState.timer.stage !== 'off'
    && !nextState.timer.manualPaused
    && !nextState.timer.pausedByDispute
    && !isMarkHoldActive(nextState)
    && context.now >= nextState.timer.endsAt + graceMs
  ) {
    const expiredAt = nextState.timer.endsAt;

    if (nextState.timer.stage === 'captain') {
      nextState = withCue(
        {
          ...nextState,
          timer: {
            ...nextState.timer,
            stage: 'guessers_waiting_clue',
            isFirstCaptainTurn: false,
            startedAt: expiredAt,
            endsAt: expiredAt + nextState.timerConfig.guessSeconds * 1000,
          },
        },
        'overtime_started',
      );
    } else {
      if (nextState.phase === 'guess') {
        const majority = resolveMajorityMarkOnTimeout(nextState);
        if (majority.kind === 'card') {
          nextState = revealCardById(nextState, majority.cardId, { ...context, now: expiredAt });
          continue;
        }
      }
      nextState = withCue(
        transitionToNextCaptain(expireActiveGrace(nextState, expiredAt), expiredAt),
        'turn_passed',
      );
    }
  }

  return nextState;
}

export function applyAction(
  state: CodenamesState,
  actor: CodenamesViewer,
  action: CodenamesAction,
  context: StepContext,
): CodenamesState {
  const graceMs = context.graceMs ?? TIMER_GRACE_MS;
  const current =
    action.type === 'toggle_timer_pause' || action.type === 'resolve_dispute'
      ? expirePendingDisputes(state, context.now, graceMs)
      : expireTurn(state, context);

  if (action.type !== 'resolve_dispute' && hasPendingDispute(current)) {
    throw new CodenamesRuleError('ERR_DISPUTE_PENDING');
  }

  switch (action.type) {
    case 'submit_clue':
      return submitClue(current, actor, action.word, action.count, context);
    case 'captain_edit_clue':
      return captainEditClue(current, actor, action.clueId, action.word, action.count, context);
    case 'host_edit_clue':
      return hostEditClue(current, actor, action.clueId, action.word, action.count, context);
    case 'toggle_ping':
      return togglePing(current, actor, action.cardId, context);
    case 'ping_card':
      return pingCard(current, actor, action.cardId, context);
    case 'reveal_card':
      return revealCard(current, actor, action.cardId, context);
    case 'end_turn':
      return endTurn(current, actor, context);
    case 'skip_turn':
      return passClueTurn(current, actor, context);
    case 'toggle_timer_pause':
      return toggleTimerPause(current, actor, context);
    case 'file_dispute':
      return fileDispute(current, actor, action.clueId, action.reason, action.filedByLabel, context);
    case 'resolve_dispute':
      return resolveDispute(current, actor, action.disputeId, action.uphold, context);
    case 'select_bonus_card':
      return selectBonusCard(current, actor, action.cardId);
    case 'confirm_bonus_reveal':
      return confirmBonusReveal(current, actor, context);
  }
}
