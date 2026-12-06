import {
  DEFAULT_HAT_CONFIG,
  HAT_TEAM_ORDER,
  HatRuleError,
  type HatAction,
  type HatConfig,
  type HatCueKind,
  type HatDispute,
  type HatState,
  type HatStepContext,
  type HatTeamId,
  type HatTeamState,
  type HatTurnLogEntry,
  type HatView,
  type HatViewer,
  type HatWordOutcome,
} from './types';
import { DEFAULT_HAT_WORDS, shuffleDeterministic } from './words';

export const HAT_TIMER_GRACE_MS = 350;
export const HAT_SKIP_COOLDOWN_MS = 1500;
export const HAT_REVIEW_GRACE_MS = 2500;

export function normalizeHatConfig(raw?: Partial<HatConfig>): HatConfig {
  const teamCount = raw?.teamCount === 3 || raw?.teamCount === 4 ? raw.teamCount : raw?.teamCount === 2 ? 2 : DEFAULT_HAT_CONFIG.teamCount;
  const turnSeconds = clampInt(raw?.turnSeconds ?? DEFAULT_HAT_CONFIG.turnSeconds, 20, 120);
  const targetScore = clampInt(raw?.targetScore ?? DEFAULT_HAT_CONFIG.targetScore, 10, 100);
  const skipPenalty: 0 | -1 = raw?.skipPenalty === 0 ? 0 : -1;
  const freeSkipsPerTurn = clampInt(raw?.freeSkipsPerTurn ?? DEFAULT_HAT_CONFIG.freeSkipsPerTurn, 1, 10);

  return {
    variant: 'classic',
    teamCount,
    turnSeconds,
    targetScore,
    skipPenalty,
    freeSkipsPerTurn,
  };
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function hatOutcomeDelta(outcome: HatWordOutcome, skipPenalty: 0 | -1): number {
  if (outcome === 'guessed') return 1;
  if (outcome === 'skipped') return skipPenalty;
  return 0;
}

export function hatTurnDelta(entries: readonly HatTurnLogEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.delta, 0);
}

function buildWordsPool(customWords: readonly string[] | undefined, seed: number): string[] {
  const source = customWords && customWords.length >= 15 ? customWords : DEFAULT_HAT_WORDS;
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of source) {
    const clean = raw.trim().toUpperCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    unique.push(clean);
  }
  return shuffleDeterministic(unique, seed);
}

function ensureDeckWords(
  state: Pick<HatState, 'allWords' | 'seed' | 'deckEpoch'>,
  remainingWords: string[],
): { remainingWords: string[]; deckEpoch: number } {
  if (remainingWords.length > 0) {
    return { remainingWords, deckEpoch: state.deckEpoch };
  }
  const nextEpoch = state.deckEpoch + 1;
  const reshuffled = shuffleDeterministic(
    state.allWords,
    (state.seed ^ Math.imul(nextEpoch, 0x9e3779b9)) >>> 0,
  );
  return { remainingWords: reshuffled, deckEpoch: nextEpoch };
}

function makeTeams(teamCount: 2 | 3 | 4, existing?: readonly HatTeamState[]): HatTeamState[] {
  const ids = HAT_TEAM_ORDER.slice(0, teamCount);
  return ids.map((id) => {
    const prev = existing?.find((team) => team.id === id);
    return {
      id,
      score: 0,
      memberIds: prev ? [...prev.memberIds] : [],
      explainerId: prev?.explainerId ?? (prev?.memberIds[0] ?? null),
    };
  });
}

/** Перемещает игрока в указанную команду, гарантированно удаляя его из всех остальных. */
function movePlayerToTeam(state: HatState, targetId: string, teamId: HatTeamId): HatTeamState[] {
  return state.teams.map((team) => {
    const filtered = team.memberIds.filter((id) => id !== targetId);
    if (team.id !== teamId) {
      const explainerId = team.explainerId === targetId ? (filtered[0] ?? null) : team.explainerId;
      return { ...team, memberIds: filtered, explainerId };
    }
    const memberIds = [...filtered, targetId];
    const explainerId = team.explainerId && memberIds.includes(team.explainerId)
      ? team.explainerId
      : memberIds[0] ?? null;
    return { ...team, memberIds, explainerId };
  });
}

/** Следующий индекс команды с игроками, пропуская пустые слоты при 3–4 командах. */
function nextNonEmptyTeamIndex(teams: readonly HatTeamState[], currentIndex: number): number {
  const count = teams.length;
  if (count === 0) return 0;
  const hasNonEmpty = teams.some((team) => team.memberIds.length > 0);
  if (!hasNonEmpty) return (currentIndex + 1) % count;
  let index = currentIndex;
  for (let step = 0; step < count; step += 1) {
    index = (index + 1) % count;
    if (teams[index]!.memberIds.length > 0) return index;
  }
  return (currentIndex + 1) % count;
}

function nextCue(state: { cueSeq: number }, kind: HatCueKind, at: number) {
  const seq = state.cueSeq + 1;
  return {
    cueSeq: seq,
    lastCue: { seq, kind, at },
  };
}

function appendJournal(
  state: HatState,
  code: string,
  params: Record<string, string | number | boolean>,
  at: number,
): Pick<HatState, 'journal' | 'journalSeq'> {
  const seq = state.journalSeq + 1;
  return {
    journalSeq: seq,
    journal: [...state.journal, { seq, code, params, at }].slice(-200),
  };
}

export interface CreateHatGameOptions {
  seed: number;
  now: number;
  config?: Partial<HatConfig>;
  words?: readonly string[];
  initialTeams?: readonly HatTeamState[];
  initialCue?: 'game_reshuffled' | null;
  minCueSeq?: number;
}

export function createHatGame(options: CreateHatGameOptions): HatState {
  const config = normalizeHatConfig(options.config);
  const allWords = buildWordsPool(options.words, options.seed);
  const durationMs = config.turnSeconds * 1000;
  const baseCueSeq = Math.max(0, (options.minCueSeq ?? 1) - 1);
  const cuePart = options.initialCue
    ? {
        cueSeq: baseCueSeq + 1,
        lastCue: { seq: baseCueSeq + 1, kind: options.initialCue, at: options.now },
      }
    : {
        cueSeq: baseCueSeq,
        lastCue: null,
      };

  return {
    seed: options.seed,
    deckEpoch: 0,
    config,
    phase: 'ready',
    turnNumber: 1,
    activeTeamIndex: 0,
    teams: makeTeams(config.teamCount, options.initialTeams),
    allWords,
    remainingWords: [...allWords],
    readyPlayerIds: [],
    turnWordsSeen: 0,
    turnBaseScore: 0,
    skipCooldownUntil: 0,
    skipsUsedThisTurn: 0,
    turnLog: [],
    reviewUnlockAt: 0,
    activeDispute: null,
    disputeSeq: 0,
    timer: {
      durationMs,
      endsAt: options.now + durationMs,
      paused: true,
      pausedRemainingMs: durationMs,
    },
    winner: null,
    finishReason: null,
    ...cuePart,
    journal: [],
    journalSeq: 0,
  };
}

export function reshuffleHatWords(
  state: HatState,
  options: { seed: number; now: number; words?: readonly string[] },
): HatState {
  return createHatGame({
    seed: options.seed,
    now: options.now,
    config: state.config,
    ...(options.words ? { words: options.words } : {}),
    initialTeams: state.teams,
    initialCue: 'game_reshuffled',
    minCueSeq: state.cueSeq + 1,
  });
}

function getActiveTeam(state: HatState): HatTeamState {
  return state.teams[state.activeTeamIndex] ?? state.teams[0]!;
}

function resolveExplainerId(team: HatTeamState): string | null {
  if (team.explainerId && team.memberIds.includes(team.explainerId)) {
    return team.explainerId;
  }
  return team.memberIds[0] ?? null;
}

function ensureTeamExists(state: HatState, teamId: HatTeamId): HatTeamState {
  const found = state.teams.find((team) => team.id === teamId);
  if (!found) {
    throw new HatRuleError('ERR_INVALID_TEAM', 'Команда не активна в текущей раскладке');
  }
  return found;
}

function rotateExplainer(team: HatTeamState): HatTeamState {
  if (team.memberIds.length <= 1) {
    return { ...team, explainerId: team.memberIds[0] ?? null };
  }
  const currentId = resolveExplainerId(team);
  const idx = currentId ? team.memberIds.indexOf(currentId) : -1;
  const nextIdx = (idx + 1) % team.memberIds.length;
  return {
    ...team,
    explainerId: team.memberIds[nextIdx] ?? team.memberIds[0] ?? null,
  };
}

function computeWinner(teams: readonly HatTeamState[]): HatTeamId | 'draw' {
  let maxScore = -Infinity;
  let leaders: HatTeamId[] = [];
  for (const team of teams) {
    if (team.score > maxScore) {
      maxScore = team.score;
      leaders = [team.id];
    } else if (team.score === maxScore) {
      leaders.push(team.id);
    }
  }
  return leaders.length === 1 ? leaders[0]! : 'draw';
}

function startExplainingTurn(state: HatState, teams: HatTeamState[], now: number): HatState {
  const activeTeam = teams[state.activeTeamIndex] ?? teams[0]!;
  const deck = ensureDeckWords(state, state.remainingWords);
  if (deck.remainingWords.length === 0) {
    throw new HatRuleError('ERR_EMPTY_HAT', 'В колоде не осталось слов');
  }
  const durationMs = state.config.turnSeconds * 1000;
  return {
    ...state,
    teams,
    phase: 'explaining',
    remainingWords: deck.remainingWords,
    deckEpoch: deck.deckEpoch,
    readyPlayerIds: [],
    turnBaseScore: activeTeam.score,
    turnWordsSeen: 1,
    skipCooldownUntil: 0,
    skipsUsedThisTurn: 0,
    turnLog: [],
    reviewUnlockAt: 0,
    activeDispute: null,
    timer: {
      durationMs,
      endsAt: now + durationMs,
      paused: false,
      pausedRemainingMs: null,
    },
    ...nextCue(state, 'turn_started', now),
    ...appendJournal(state, 'HAT_TURN_STARTED', { team: activeTeam.id }, now),
  };
}

function enterReview(state: HatState, cueKind: HatCueKind, now: number, timeoutEntry?: HatTurnLogEntry): HatState {
  const turnLog = timeoutEntry ? [...state.turnLog, timeoutEntry] : state.turnLog;
  // При таймауте текущее слово уходит в отбой (Alias-правило).
  const afterPop = timeoutEntry && state.remainingWords.length > 0
    ? state.remainingWords.slice(1)
    : state.remainingWords;
  const deck = ensureDeckWords(state, afterPop);
  return {
    ...state,
    phase: 'review',
    remainingWords: deck.remainingWords,
    deckEpoch: deck.deckEpoch,
    turnLog,
    reviewUnlockAt: now + HAT_REVIEW_GRACE_MS,
    activeDispute: null,
    timer: {
      ...state.timer,
      paused: true,
      pausedRemainingMs: 0,
      endsAt: now,
    },
    ...nextCue(state, cueKind, now),
  };
}

export function expireHatTurn(state: HatState, context: HatStepContext): HatState {
  if (state.phase !== 'explaining' || state.timer.paused) {
    return state;
  }
  if (context.now < state.timer.endsAt) {
    return state;
  }

  const currentWord = state.remainingWords[0];
  const timeoutEntry: HatTurnLogEntry | undefined = currentWord
    ? {
        id: `t${state.turnNumber}-w${state.turnLog.length + 1}`,
        word: currentWord,
        outcome: 'timeout',
        delta: 0,
        wordNumber: state.turnWordsSeen,
        at: context.now,
      }
    : undefined;

  return enterReview(state, 'turn_timeout', context.now, timeoutEntry);
}

export function skipHatTurn(state: HatState, context: HatStepContext): HatState {
  if (state.phase === 'finished') {
    return state;
  }
  const nextIndex = nextNonEmptyTeamIndex(state.teams, state.activeTeamIndex);
  const durationMs = state.config.turnSeconds * 1000;
  return {
    ...state,
    phase: 'ready',
    activeTeamIndex: nextIndex,
    turnNumber: state.turnNumber + 1,
    readyPlayerIds: [],
    turnWordsSeen: 0,
    skipCooldownUntil: 0,
    skipsUsedThisTurn: 0,
    turnLog: [],
    reviewUnlockAt: 0,
    activeDispute: null,
    timer: {
      durationMs,
      endsAt: context.now + durationMs,
      paused: true,
      pausedRemainingMs: durationMs,
    },
    ...nextCue(state, 'turn_finished', context.now),
  };
}

export function applyHatAction(
  state: HatState,
  viewer: HatViewer,
  action: HatAction,
  context: HatStepContext,
): HatState {
  const now = context.now;

  switch (action.type) {
    case 'hat_join_team': {
      ensureTeamExists(state, action.team);
      const targetId = action.targetPlayerId ?? viewer.playerId;
      if (targetId !== viewer.playerId && !viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Менять команду другого игрока может только хост');
      }
      if (viewer.rolesLocked && !viewer.isHost && state.phase !== 'finished') {
        throw new HatRuleError('ERR_FORBIDDEN', 'Хост заблокировал переходы по командам');
      }
      const teams = movePlayerToTeam(state, targetId, action.team);
      const readyPlayerIds = state.phase === 'ready'
        ? state.readyPlayerIds.filter((id) => id !== targetId)
        : state.readyPlayerIds;
      return { ...state, teams, readyPlayerIds };
    }

    case 'hat_leave_team': {
      const targetId = action.targetPlayerId ?? viewer.playerId;
      if (targetId !== viewer.playerId && !viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Переводить другого игрока в зрители может только хост');
      }
      if (viewer.rolesLocked && !viewer.isHost && state.phase !== 'finished') {
        throw new HatRuleError('ERR_FORBIDDEN', 'Хост заблокировал переходы по командам');
      }
      const teams = state.teams.map((team) => {
        if (!team.memberIds.includes(targetId)) return team;
        const memberIds = team.memberIds.filter((id) => id !== targetId);
        const explainerId = team.explainerId === targetId ? (memberIds[0] ?? null) : team.explainerId;
        return { ...team, memberIds, explainerId };
      });
      const readyPlayerIds = state.phase === 'ready'
        ? state.readyPlayerIds.filter((id) => id !== targetId)
        : state.readyPlayerIds;
      return { ...state, teams, readyPlayerIds };
    }

    case 'hat_set_explainer': {
      const targetTeam = ensureTeamExists(state, action.team);
      const targetId = action.targetPlayerId;
      if (targetId !== viewer.playerId && !viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Назначать другого объясняющего может только хост');
      }
      if (viewer.rolesLocked && !viewer.isHost && state.phase !== 'finished') {
        throw new HatRuleError('ERR_FORBIDDEN', 'Хост заблокировал переходы по ролям');
      }
      if (state.phase === 'explaining' && getActiveTeam(state).id === action.team && !viewer.isHost) {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Нельзя менять объясняющего во время активного хода');
      }
      const teams = state.teams.map((team) => {
        if (team.id !== targetTeam.id) {
          const memberIds = team.memberIds.filter((id) => id !== targetId);
          const explainerId = team.explainerId === targetId ? (memberIds[0] ?? null) : team.explainerId;
          return { ...team, memberIds, explainerId };
        }
        const memberIds = team.memberIds.includes(targetId)
          ? team.memberIds
          : [...team.memberIds, targetId];
        return { ...team, memberIds, explainerId: targetId };
      });
      const readyPlayerIds = state.phase === 'ready'
        ? state.readyPlayerIds.filter((id) => id !== targetId)
        : state.readyPlayerIds;
      return { ...state, teams, readyPlayerIds };
    }

    case 'hat_configure': {
      if (!viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Настройки «Шляпы» меняет только хост');
      }
      const nextConfig = normalizeHatConfig({
        ...state.config,
        ...(action.teamCount !== undefined ? { teamCount: action.teamCount } : {}),
        ...(action.turnSeconds !== undefined ? { turnSeconds: action.turnSeconds } : {}),
        ...(action.targetScore !== undefined ? { targetScore: action.targetScore } : {}),
        ...(action.skipPenalty !== undefined ? { skipPenalty: action.skipPenalty } : {}),
        ...(action.freeSkipsPerTurn !== undefined ? { freeSkipsPerTurn: action.freeSkipsPerTurn } : {}),
      });
      return createHatGame({
        seed: (state.seed + 1) >>> 0,
        now,
        config: nextConfig,
        initialTeams: state.teams,
        initialCue: 'game_reshuffled',
        minCueSeq: state.cueSeq + 1,
      });
    }

    case 'hat_toggle_ready': {
      if (state.phase !== 'ready') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Подтверждать готовность можно только перед стартом хода');
      }
      const activeTeam = getActiveTeam(state);
      if (!activeTeam.memberIds.includes(viewer.playerId)) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Подтверждать готовность могут только игроки активной команды');
      }
      const currentReady = state.readyPlayerIds.filter((id) => activeTeam.memberIds.includes(id));
      const alreadyReady = currentReady.includes(viewer.playerId);
      const nextReady = alreadyReady
        ? currentReady.filter((id) => id !== viewer.playerId)
        : [...currentReady, viewer.playerId];

      const connectedSet = context.connectedPlayerIds
        ? new Set(context.connectedPlayerIds)
        : null;
      const requiredIds = connectedSet
        ? activeTeam.memberIds.filter((id) => connectedSet.has(id))
        : activeTeam.memberIds;

      if (requiredIds.length > 0 && requiredIds.every((id) => nextReady.includes(id))) {
        return startExplainingTurn(state, state.teams, now);
      }

      return {
        ...state,
        readyPlayerIds: nextReady,
      };
    }

    case 'hat_force_start_turn': {
      if (state.phase !== 'ready') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Ход уже идёт или ожидает подтверждения');
      }
      if (!viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Принудительно начать ход может только хост');
      }
      const activeTeam = getActiveTeam(state);
      const teams = activeTeam.memberIds.length > 0
        ? state.teams
        : movePlayerToTeam(state, viewer.playerId, activeTeam.id);
      return startExplainingTurn(state, teams, now);
    }

    case 'hat_mark_word': {
      if (state.phase !== 'explaining') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Сейчас не фаза объяснения');
      }
      if (state.timer.paused) {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Таймер на паузе');
      }
      const activeTeam = getActiveTeam(state);
      const explainerId = resolveExplainerId(activeTeam);
      if (viewer.playerId !== explainerId) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Отмечать слова может только объясняющий');
      }
      if (action.outcome === 'skipped') {
        if (now < state.skipCooldownUntil) {
          throw new HatRuleError('ERR_SKIP_COOLDOWN', 'Подождите секунду перед следующим пропуском');
        }
        if (state.config.skipPenalty === 0 && state.skipsUsedThisTurn >= state.config.freeSkipsPerTurn) {
          throw new HatRuleError('ERR_SKIP_LIMIT_REACHED', 'Лимит бесплатных пропусков в этом ходе исчерпан');
        }
      }

      const currentDeck = ensureDeckWords(state, state.remainingWords);
      const [word, ...rest] = currentDeck.remainingWords;
      if (!word) {
        return enterReview(state, 'turn_timeout', now);
      }
      // И угаданные, и пропущенные слова уходят в отбой (Alias-правило).
      const nextDeck = ensureDeckWords(
        { allWords: state.allWords, seed: state.seed, deckEpoch: currentDeck.deckEpoch },
        rest,
      );

      const delta = hatOutcomeDelta(action.outcome, state.config.skipPenalty);
      const entry: HatTurnLogEntry = {
        id: `t${state.turnNumber}-w${state.turnLog.length + 1}`,
        word,
        outcome: action.outcome,
        delta,
        wordNumber: state.turnWordsSeen,
        at: now,
      };

      const nextTurnLog = [...state.turnLog, entry];
      const teams = state.teams.map((team, index) => (
        index === state.activeTeamIndex
          ? { ...team, score: Math.max(0, state.turnBaseScore + hatTurnDelta(nextTurnLog)) }
          : team
      ));
      const cueKind: HatCueKind = action.outcome === 'guessed' ? 'word_guessed' : 'word_skipped';

      return {
        ...state,
        teams,
        remainingWords: nextDeck.remainingWords,
        deckEpoch: nextDeck.deckEpoch,
        turnLog: nextTurnLog,
        turnWordsSeen: state.turnWordsSeen + 1,
        skipCooldownUntil: action.outcome === 'skipped' ? now + HAT_SKIP_COOLDOWN_MS : state.skipCooldownUntil,
        skipsUsedThisTurn: action.outcome === 'skipped' ? state.skipsUsedThisTurn + 1 : state.skipsUsedThisTurn,
        ...nextCue(state, cueKind, now),
      };
    }

    case 'hat_toggle_pause': {
      if (state.phase !== 'explaining') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Пауза доступна только во время хода');
      }
      if (!viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Ставить и снимать паузу может только хост');
      }
      if (state.timer.paused) {
        const remaining = Math.max(1000, state.timer.pausedRemainingMs ?? state.timer.durationMs);
        return {
          ...state,
          timer: {
            ...state.timer,
            paused: false,
            pausedRemainingMs: null,
            endsAt: now + remaining,
          },
        };
      }
      const remaining = Math.max(0, state.timer.endsAt - now);
      return {
        ...state,
        timer: {
          ...state.timer,
          paused: true,
          pausedRemainingMs: remaining,
        },
      };
    }

    case 'hat_toggle_log_outcome': {
      if (state.phase !== 'review') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Править вердикты можно только в фазе разбора хода');
      }
      if (state.activeDispute !== null) {
        throw new HatRuleError('ERR_DISPUTE_PENDING', 'Дождитесь решения Хоста по спору');
      }
      const activeTeam = getActiveTeam(state);
      const isInActiveTeam = activeTeam.memberIds.includes(viewer.playerId);
      if (!viewer.isHost && !isInActiveTeam) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Править ленту хода может активная команда или хост');
      }

      const idx = state.turnLog.findIndex((entry) => entry.id === action.entryId);
      if (idx === -1) {
        throw new HatRuleError('ERR_ENTRY_NOT_FOUND', 'Запись в ленте хода не найдена');
      }

      const prevEntry = state.turnLog[idx]!;
      if (prevEntry.outcome === action.outcome) {
        return state;
      }

      const nextDelta = hatOutcomeDelta(action.outcome, state.config.skipPenalty);
      const nextLog = state.turnLog.map((entry, i) => (
        i === idx ? { ...entry, outcome: action.outcome, delta: nextDelta } : entry
      ));

      const teams = state.teams.map((team, i) => (
        i === state.activeTeamIndex
          ? { ...team, score: Math.max(0, state.turnBaseScore + hatTurnDelta(nextLog)) }
          : team
      ));

      return {
        ...state,
        teams,
        turnLog: nextLog,
      };
    }

    case 'hat_file_dispute': {
      if (state.phase !== 'review') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Оспорить слово можно только в фазе разбора хода');
      }
      if (state.activeDispute !== null) {
        throw new HatRuleError('ERR_DISPUTE_PENDING', 'Уже рассматривается другой спор');
      }
      const activeTeam = getActiveTeam(state);
      const viewerTeam = state.teams.find((team) => team.memberIds.includes(viewer.playerId)) ?? null;
      if (!viewerTeam || viewerTeam.id === activeTeam.id) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Оспорить слово может только игрок команды-соперника');
      }
      const idx = state.turnLog.findIndex((entry) => entry.id === action.entryId);
      if (idx === -1) {
        throw new HatRuleError('ERR_ENTRY_NOT_FOUND', 'Запись в ленте хода не найдена');
      }
      const entry = state.turnLog[idx]!;
      if (entry.outcome !== 'guessed' || entry.disputeStatus) {
        throw new HatRuleError('ERR_DISPUTE_UNAVAILABLE', 'Это слово сейчас нельзя оспорить');
      }

      const disputeSeq = state.disputeSeq + 1;
      const dispute: HatDispute = {
        id: `d${disputeSeq}`,
        entryId: entry.id,
        word: entry.word,
        team: activeTeam.id,
        filedByPlayerId: viewer.playerId,
        filedByLabel: action.filedByLabel?.trim() || 'Игрок',
        reason: (action.reason ?? '').trim().slice(0, 200),
        status: 'pending',
        createdAt: now,
      };
      const nextLog = state.turnLog.map((item, i) => (
        i === idx ? { ...item, disputeStatus: 'pending' as const } : item
      ));

      return {
        ...state,
        disputeSeq,
        activeDispute: dispute,
        turnLog: nextLog,
        ...nextCue(state, 'dispute_filed', now),
        ...appendJournal(state, 'HAT_DISPUTE_FILED', { team: activeTeam.id }, now),
      };
    }

    case 'hat_resolve_dispute': {
      if (state.phase !== 'review') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Разрешать спор можно только в фазе разбора хода');
      }
      if (!viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Выносить вердикт по спору может только хост');
      }
      if (!state.activeDispute || state.activeDispute.id !== action.disputeId) {
        throw new HatRuleError('ERR_DISPUTE_UNAVAILABLE', 'Активный спор не найден');
      }

      const targetEntryId = state.activeDispute.entryId;
      const nextLog = state.turnLog.map((item) => {
        if (item.id !== targetEntryId) return item;
        if (action.uphold) {
          return {
            ...item,
            outcome: 'timeout' as const,
            delta: 0,
            disputeStatus: 'upheld' as const,
          };
        }
        return {
          ...item,
          disputeStatus: 'rejected' as const,
        };
      });

      const teams = state.teams.map((team, i) => (
        i === state.activeTeamIndex
          ? { ...team, score: Math.max(0, state.turnBaseScore + hatTurnDelta(nextLog)) }
          : team
      ));

      return {
        ...state,
        teams,
        turnLog: nextLog,
        activeDispute: null,
        ...nextCue(state, 'dispute_resolved', now),
        ...appendJournal(
          state,
          'HAT_DISPUTE_RESOLVED',
          { team: state.activeDispute.team, upheld: action.uphold },
          now,
        ),
      };
    }

    case 'hat_finish_turn': {
      if (state.phase !== 'review') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Завершить ход можно только в фазе разбора');
      }
      const activeTeam = getActiveTeam(state);
      const explainerId = resolveExplainerId(activeTeam);
      if (!viewer.isHost && viewer.playerId !== explainerId) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Завершить ход может объясняющий или хост');
      }
      if (state.activeDispute !== null) {
        throw new HatRuleError('ERR_DISPUTE_PENDING', 'Дождитесь решения Хоста по спору');
      }
      if (!viewer.isHost && now < state.reviewUnlockAt) {
        throw new HatRuleError('ERR_REVIEW_GRACE', 'Дайте соперникам пару секунд проверить ленту');
      }

      // Проверяем достижение целевого счёта.
      const reachedTarget = state.teams.some((team) => team.score >= state.config.targetScore);
      if (reachedTarget) {
        const winner = computeWinner(state.teams);
        return {
          ...state,
          phase: 'finished',
          winner,
          finishReason: 'target_score',
          reviewUnlockAt: 0,
          activeDispute: null,
          ...nextCue(state, 'game_finished', now),
          ...appendJournal(state, 'HAT_FINISHED', { winner, reason: 'target_score' }, now),
        };
      }

      const nextDeck = ensureDeckWords(state, state.remainingWords);
      const rotatedTeams = state.teams.map((team, idx) => (
        idx === state.activeTeamIndex ? rotateExplainer(team) : team
      ));
      const nextTeamIndex = nextNonEmptyTeamIndex(rotatedTeams, state.activeTeamIndex);
      const durationMs = state.config.turnSeconds * 1000;

      return {
        ...state,
        phase: 'ready',
        turnNumber: state.turnNumber + 1,
        activeTeamIndex: nextTeamIndex,
        teams: rotatedTeams,
        remainingWords: nextDeck.remainingWords,
        deckEpoch: nextDeck.deckEpoch,
        readyPlayerIds: [],
        turnWordsSeen: 0,
        skipCooldownUntil: 0,
        skipsUsedThisTurn: 0,
        reviewUnlockAt: 0,
        activeDispute: null,
        timer: {
          durationMs,
          endsAt: now + durationMs,
          paused: true,
          pausedRemainingMs: durationMs,
        },
        ...nextCue(state, 'turn_finished', now),
        ...appendJournal(
          state,
          'HAT_TURN_FINISHED',
          { team: activeTeam.id, delta: hatTurnDelta(state.turnLog) },
          now,
        ),
      };
    }
  }
}

export function projectHatState(state: HatState, viewer: HatViewer): HatView {
  const activeTeam = getActiveTeam(state);
  const activeExplainerId = resolveExplainerId(activeTeam);
  const isExplainer = activeExplainerId !== null && viewer.playerId === activeExplainerId;
  const isInActiveTeam = activeTeam.memberIds.includes(viewer.playerId);
  const viewerTeam = state.teams.find((team) => team.memberIds.includes(viewer.playerId)) ?? null;

  // Секрет нельзя отдавать на паузе: сервер шлёт currentWord: null, а не прячет слово CSS-шторкой.
  const currentWord =
    state.phase === 'explaining' && isExplainer && !state.timer.paused
      ? (state.remainingWords[0] ?? null)
      : null;

  const connectedSet = viewer.connectedPlayerIds
    ? new Set(viewer.connectedPlayerIds)
    : null;
  const requiredReadyCount = connectedSet
    ? activeTeam.memberIds.filter((id) => connectedSet.has(id)).length
    : activeTeam.memberIds.length;

  const canToggleReady = state.phase === 'ready' && isInActiveTeam;
  const canForceStart = state.phase === 'ready' && viewer.isHost;
  // Пауза — строго Хост-онли.
  const canPause = state.phase === 'explaining' && viewer.isHost;

  const freeSkipsLeft = state.config.skipPenalty === 0
    ? Math.max(0, state.config.freeSkipsPerTurn - state.skipsUsedThisTurn)
    : null;
  const canSkip =
    state.phase === 'explaining'
    && isExplainer
    && !state.timer.paused
    && (freeSkipsLeft === null || freeSkipsLeft > 0);

  const canReviewEdit =
    state.phase === 'review'
    && state.activeDispute === null
    && (viewer.isHost || isInActiveTeam);
  const canFinishTurn =
    state.phase === 'review'
    && state.activeDispute === null
    && (viewer.isHost || isExplainer);
  const canFileDispute =
    state.phase === 'review'
    && state.activeDispute === null
    && viewerTeam !== null
    && viewerTeam.id !== activeTeam.id;

  return {
    phase: state.phase,
    config: state.config,
    turnNumber: state.turnNumber,
    activeTeam: activeTeam.id,
    activeExplainerId,
    teams: state.teams.map((team) => ({
      id: team.id,
      score: team.score,
      memberIds: [...team.memberIds],
      explainerId: resolveExplainerId(team),
    })),
    currentWordIndex: Math.max(1, state.turnWordsSeen),
    currentWord,
    isExplainer,
    readyPlayerIds: state.readyPlayerIds.filter((id) => activeTeam.memberIds.includes(id)),
    requiredReadyCount,
    canToggleReady,
    canForceStart,
    canPause,
    canSkip,
    skipCooldownUntil: isExplainer ? state.skipCooldownUntil : 0,
    freeSkipsLeft,
    canReviewEdit,
    canFinishTurn,
    reviewUnlockAt: state.reviewUnlockAt,
    activeDispute: state.activeDispute,
    canFileDispute,
    turnLog: state.turnLog,
    turnDelta: hatTurnDelta(state.turnLog),
    timer: state.timer,
    winner: state.winner,
    finishReason: state.finishReason,
    lastCue: state.lastCue,
    journal: state.journal,
  };
}
