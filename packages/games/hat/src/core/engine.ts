import {
  DEFAULT_HAT_CONFIG,
  HAT_TEAM_ORDER,
  HatRuleError,
  type HatAction,
  type HatConfig,
  type HatCueKind,
  type HatDispute,
  type HatSoloPair,
  type HatSoloPlayerState,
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
  const format = raw?.format === 'solo' ? 'solo' : 'teams';
  const endless = Boolean(raw?.endless);
  const goalMode = raw?.goalMode === 'rounds' ? 'rounds' : 'score';
  const teamCount = raw?.teamCount === 3 || raw?.teamCount === 4 ? raw.teamCount : raw?.teamCount === 2 ? 2 : DEFAULT_HAT_CONFIG.teamCount;
  const targetScore = clampInt(raw?.targetScore ?? DEFAULT_HAT_CONFIG.targetScore, 10, 100);
  const targetRounds = clampInt(raw?.targetRounds ?? DEFAULT_HAT_CONFIG.targetRounds, 2, 10);
  const turnSeconds = clampInt(raw?.turnSeconds ?? DEFAULT_HAT_CONFIG.turnSeconds, 20, 120);
  const skipPenalty: 0 | -1 = raw?.skipPenalty === 0 ? 0 : -1;
  const freeSkipsPerTurn = clampInt(raw?.freeSkipsPerTurn ?? DEFAULT_HAT_CONFIG.freeSkipsPerTurn, 1, 10);

  return {
    variant: 'classic',
    format,
    endless,
    goalMode,
    teamCount,
    targetScore,
    targetRounds,
    turnSeconds,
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

/** В соло-режиме отгадывающий получает +1 за угаданное слово и 0 за пропуск/таймаут. */
export function hatSoloGuesserDelta(entries: readonly HatTurnLogEntry[]): number {
  return entries.reduce((sum, entry) => sum + (entry.outcome === 'guessed' ? 1 : 0), 0);
}

/** Круговой сдвиг Round-Robin: каждый игрок объясняет каждому по 1 разу без подряд идущих объяснений. */
export function buildSoloPairs(playerIds: readonly string[]): HatSoloPair[] {
  const n = playerIds.length;
  if (n < 2) return [];
  const pairs: HatSoloPair[] = [];
  for (let shift = 1; shift < n; shift += 1) {
    for (let i = 0; i < n; i += 1) {
      pairs.push({
        explainerId: playerIds[i]!,
        guesserId: playerIds[(i + shift) % n]!,
      });
    }
  }
  return pairs;
}

function rebuildSoloSchedule(
  soloPlayers: readonly HatSoloPlayerState[],
  currentActivePair: HatSoloPair | null,
): { activePair: HatSoloPair | null; soloPairsQueue: HatSoloPair[] } {
  const ids = soloPlayers.map((p) => p.id);
  if (ids.length < 2) {
    return { activePair: null, soloPairsQueue: [] };
  }
  const allPairs = buildSoloPairs(ids);
  if (
    currentActivePair
    && currentActivePair.explainerId !== currentActivePair.guesserId
    && ids.includes(currentActivePair.explainerId)
    && ids.includes(currentActivePair.guesserId)
  ) {
    const matchIdx = allPairs.findIndex(
      (p) => p.explainerId === currentActivePair.explainerId && p.guesserId === currentActivePair.guesserId,
    );
    const queue = matchIdx >= 0
      ? [...allPairs.slice(matchIdx + 1), ...allPairs.slice(0, matchIdx)]
      : allPairs;
    return { activePair: currentActivePair, soloPairsQueue: queue };
  }
  return {
    activePair: allPairs[0] ?? null,
    soloPairsQueue: allPairs.slice(1),
  };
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
      turnsCompleted: 0,
      memberIds: prev ? [...prev.memberIds] : [],
      explainerId: prev?.explainerId ?? (prev?.memberIds[0] ?? null),
    };
  });
}

function makeSoloPlayers(
  initialSoloPlayerIds?: readonly string[],
  fallbackTeams?: readonly HatTeamState[],
): HatSoloPlayerState[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  const push = (id: string) => {
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  };
  if (initialSoloPlayerIds && initialSoloPlayerIds.length > 0) {
    for (const id of initialSoloPlayerIds) push(id);
  } else if (fallbackTeams) {
    for (const team of fallbackTeams) {
      for (const id of team.memberIds) push(id);
    }
  }
  return ids.map((id) => ({ id, score: 0, turnsAsExplainer: 0 }));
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

/** Следующий индекс команды с игроками; в режиме раундов пропускает уже завершившие команды. */
function nextEligibleTeamIndex(
  teams: readonly HatTeamState[],
  currentIndex: number,
  config: HatConfig,
): number {
  const count = teams.length;
  if (count === 0) return 0;
  const isRoundsMode = !config.endless && config.goalMode === 'rounds';

  const hasUnfinishedNonEmpty = isRoundsMode
    && teams.some((team) => team.memberIds.length > 0 && team.turnsCompleted < config.targetRounds);

  if (hasUnfinishedNonEmpty) {
    let idx = currentIndex;
    for (let step = 0; step < count; step += 1) {
      idx = (idx + 1) % count;
      const team = teams[idx]!;
      if (team.memberIds.length > 0 && team.turnsCompleted < config.targetRounds) {
        return idx;
      }
    }
  }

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
  initialSoloPlayerIds?: readonly string[];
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

  const teams = makeTeams(config.teamCount, options.initialTeams);
  const soloPlayers = config.format === 'solo'
    ? makeSoloPlayers(options.initialSoloPlayerIds, options.initialTeams)
    : [];
  const soloSchedule = config.format === 'solo'
    ? rebuildSoloSchedule(soloPlayers, null)
    : { activePair: null, soloPairsQueue: [] };

  return {
    seed: options.seed,
    deckEpoch: 0,
    config,
    phase: 'ready',
    turnNumber: 1,
    activeTeamIndex: 0,
    teams,
    soloPlayers,
    soloScoreArchive: {},
    soloPairsQueue: soloSchedule.soloPairsQueue,
    activePair: soloSchedule.activePair,
    allWords,
    remainingWords: [...allWords],
    readyPlayerIds: [],
    turnWordsSeen: 0,
    turnBaseScores: {},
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
    winnerPlayerIds: [],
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
    initialSoloPlayerIds: state.soloPlayers.map((p) => p.id),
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

function computeSoloWinners(players: readonly HatSoloPlayerState[]): string[] {
  if (players.length === 0) return [];
  let maxScore = -Infinity;
  let leaders: string[] = [];
  for (const player of players) {
    if (player.score > maxScore) {
      maxScore = player.score;
      leaders = [player.id];
    } else if (player.score === maxScore) {
      leaders.push(player.id);
    }
  }
  return leaders;
}

/** Применяет пересчёт очков строго от turnBaseScores (без фантомных очков). */
function applyTurnLogScores(
  state: HatState,
  nextTurnLog: readonly HatTurnLogEntry[],
): Pick<HatState, 'teams' | 'soloPlayers'> {
  if (state.config.format === 'solo') {
    const pair = state.activePair;
    if (!pair) return { teams: state.teams, soloPlayers: state.soloPlayers };
    const explainerDelta = hatTurnDelta(nextTurnLog);
    const guesserDelta = hatSoloGuesserDelta(nextTurnLog);
    const soloPlayers = state.soloPlayers.map((player) => {
      if (player.id === pair.explainerId) {
        const base = state.turnBaseScores[player.id] ?? player.score;
        return { ...player, score: Math.max(0, base + explainerDelta) };
      }
      if (player.id === pair.guesserId) {
        const base = state.turnBaseScores[player.id] ?? player.score;
        return { ...player, score: Math.max(0, base + guesserDelta) };
      }
      return player;
    });
    return { teams: state.teams, soloPlayers };
  }

  const activeTeam = getActiveTeam(state);
  const base = state.turnBaseScores[activeTeam.id] ?? activeTeam.score;
  const delta = hatTurnDelta(nextTurnLog);
  const teams = state.teams.map((team, index) => (
    index === state.activeTeamIndex
      ? { ...team, score: Math.max(0, base + delta) }
      : team
  ));
  return { teams, soloPlayers: state.soloPlayers };
}

/** Откатывает очки текущего хода к turnBaseScores (для replay / прерывания хода). */
function rollbackTurnScores(state: HatState): Pick<HatState, 'teams' | 'soloPlayers'> {
  return applyTurnLogScores(state, []);
}

function startExplainingTurn(
  state: HatState,
  teams: HatTeamState[],
  now: number,
): HatState {
  const deck = ensureDeckWords(state, state.remainingWords);
  if (deck.remainingWords.length === 0) {
    throw new HatRuleError('ERR_EMPTY_HAT', 'В колоде не осталось слов');
  }
  const durationMs = state.config.turnSeconds * 1000;

  let turnBaseScores: Record<string, number> = {};
  let journalParams: Record<string, string | number | boolean> = {};

  if (state.config.format === 'solo') {
    const pair = state.activePair;
    if (!pair) {
      throw new HatRuleError('ERR_NOT_ENOUGH_PLAYERS', 'Для старта нужно минимум 2 игрока');
    }
    const exp = state.soloPlayers.find((p) => p.id === pair.explainerId);
    const gue = state.soloPlayers.find((p) => p.id === pair.guesserId);
    turnBaseScores = {
      [pair.explainerId]: exp?.score ?? 0,
      [pair.guesserId]: gue?.score ?? 0,
    };
    journalParams = { format: 'solo' };
  } else {
    const activeTeam = teams[state.activeTeamIndex] ?? teams[0]!;
    turnBaseScores = { [activeTeam.id]: activeTeam.score };
    journalParams = { team: activeTeam.id };
  }

  return {
    ...state,
    teams,
    phase: 'explaining',
    remainingWords: deck.remainingWords,
    deckEpoch: deck.deckEpoch,
    readyPlayerIds: [],
    turnBaseScores,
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
    ...appendJournal(state, 'HAT_TURN_STARTED', journalParams, now),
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
  const durationMs = state.config.turnSeconds * 1000;
  if (state.config.format === 'solo') {
    const nextPair = state.soloPairsQueue[0] ?? state.activePair;
    const nextQueue = state.soloPairsQueue.slice(1);
    return {
      ...state,
      phase: 'ready',
      activePair: nextPair,
      soloPairsQueue: nextQueue,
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
  const nextIndex = nextEligibleTeamIndex(state.teams, state.activeTeamIndex, state.config);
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

    case 'hat_join_solo': {
      if (state.config.format !== 'solo') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Действие доступно только в соло-режиме');
      }
      const targetId = action.targetPlayerId ?? viewer.playerId;
      if (targetId !== viewer.playerId && !viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Добавлять другого игрока в соло может только хост');
      }
      if (viewer.rolesLocked && !viewer.isHost && state.phase !== 'finished') {
        throw new HatRuleError('ERR_FORBIDDEN', 'Хост заблокировал переходы по слотам');
      }
      if (state.soloPlayers.some((p) => p.id === targetId)) {
        return state;
      }
      const archived = state.soloScoreArchive[targetId];
      const nextPlayers: HatSoloPlayerState[] = [
        ...state.soloPlayers,
        {
          id: targetId,
          score: archived?.score ?? 0,
          turnsAsExplainer: archived?.turnsAsExplainer ?? 0,
        },
      ];
      const schedule = rebuildSoloSchedule(nextPlayers, state.activePair);
      return {
        ...state,
        soloPlayers: nextPlayers,
        activePair: schedule.activePair,
        soloPairsQueue: schedule.soloPairsQueue,
      };
    }

    case 'hat_leave_team': {
      const targetId = action.targetPlayerId ?? viewer.playerId;
      if (targetId !== viewer.playerId && !viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Переводить другого игрока в зрители может только хост');
      }
      if (viewer.rolesLocked && !viewer.isHost && state.phase !== 'finished') {
        throw new HatRuleError('ERR_FORBIDDEN', 'Хост заблокировал переходы по командам');
      }

      if (state.config.format === 'solo') {
        const existing = state.soloPlayers.find((p) => p.id === targetId);
        if (!existing) return state;

        const inActivePair = Boolean(
          state.activePair
          && (state.activePair.explainerId === targetId || state.activePair.guesserId === targetId),
        );
        const midTurn = state.phase === 'explaining' || state.phase === 'review';

        if (inActivePair && midTurn && !viewer.isHost) {
          throw new HatRuleError('ERR_INVALID_PHASE', 'Нельзя покидать активную пару во время хода');
        }

        // Если Хост переводит участника активной пары в зрители во время хода — безопасно откатываем ход в ready.
        const rolled = inActivePair && midTurn ? rollbackTurnScores(state) : { teams: state.teams, soloPlayers: state.soloPlayers };
        const archivedEntry = rolled.soloPlayers.find((p) => p.id === targetId) ?? existing;
        const soloScoreArchive = {
          ...state.soloScoreArchive,
          [targetId]: { score: archivedEntry.score, turnsAsExplainer: archivedEntry.turnsAsExplainer },
        };
        const nextPlayers = rolled.soloPlayers.filter((p) => p.id !== targetId);
        const schedule = rebuildSoloSchedule(nextPlayers, inActivePair ? null : state.activePair);
        const durationMs = state.config.turnSeconds * 1000;

        if (inActivePair && midTurn) {
          return {
            ...state,
            phase: 'ready',
            soloPlayers: nextPlayers,
            soloScoreArchive,
            activePair: schedule.activePair,
            soloPairsQueue: schedule.soloPairsQueue,
            readyPlayerIds: [],
            turnLog: [],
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
          };
        }

        return {
          ...state,
          soloPlayers: nextPlayers,
          soloScoreArchive,
          activePair: schedule.activePair,
          soloPairsQueue: schedule.soloPairsQueue,
          readyPlayerIds: state.readyPlayerIds.filter((id) => id !== targetId),
        };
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
        ...(action.format !== undefined ? { format: action.format } : {}),
        ...(action.endless !== undefined ? { endless: action.endless } : {}),
        ...(action.goalMode !== undefined ? { goalMode: action.goalMode } : {}),
        ...(action.teamCount !== undefined ? { teamCount: action.teamCount } : {}),
        ...(action.targetScore !== undefined ? { targetScore: action.targetScore } : {}),
        ...(action.targetRounds !== undefined ? { targetRounds: action.targetRounds } : {}),
        ...(action.turnSeconds !== undefined ? { turnSeconds: action.turnSeconds } : {}),
        ...(action.skipPenalty !== undefined ? { skipPenalty: action.skipPenalty } : {}),
        ...(action.freeSkipsPerTurn !== undefined ? { freeSkipsPerTurn: action.freeSkipsPerTurn } : {}),
      });

      // При переходе solo -> teams переносим соло-игроков по командам, чтобы стол не оставался пустым.
      let initialTeams = state.teams;
      if (state.config.format === 'solo' && nextConfig.format === 'teams' && state.soloPlayers.length > 0) {
        const emptyTeams = makeTeams(nextConfig.teamCount);
        state.soloPlayers.forEach((player, idx) => {
          const team = emptyTeams[idx % emptyTeams.length]!;
          team.memberIds.push(player.id);
          if (!team.explainerId) team.explainerId = player.id;
        });
        initialTeams = emptyTeams;
      }

      const initialSoloPlayerIds = state.config.format === 'solo'
        ? state.soloPlayers.map((p) => p.id)
        : undefined;

      return createHatGame({
        seed: (state.seed + 1) >>> 0,
        now,
        config: nextConfig,
        initialTeams,
        ...(initialSoloPlayerIds ? { initialSoloPlayerIds } : {}),
        initialCue: 'game_reshuffled',
        minCueSeq: state.cueSeq + 1,
      });
    }

    case 'hat_toggle_ready': {
      if (state.phase !== 'ready') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Подтверждать готовность можно только перед стартом хода');
      }
      const connectedSet = context.connectedPlayerIds
        ? new Set(context.connectedPlayerIds)
        : null;

      if (state.config.format === 'solo') {
        const connectedSolo = connectedSet
          ? state.soloPlayers.filter((p) => connectedSet.has(p.id))
          : state.soloPlayers;
        if (connectedSolo.length < 2 || !state.activePair) {
          throw new HatRuleError('ERR_NOT_ENOUGH_PLAYERS', 'Для старта нужно минимум 2 игрока');
        }
        const pairIds = [state.activePair.explainerId, state.activePair.guesserId];
        if (!pairIds.includes(viewer.playerId)) {
          throw new HatRuleError('ERR_FORBIDDEN', 'Подтверждать готовность могут только игроки активной пары');
        }
        const currentReady = state.readyPlayerIds.filter((id) => pairIds.includes(id));
        const alreadyReady = currentReady.includes(viewer.playerId);
        const nextReady = alreadyReady
          ? currentReady.filter((id) => id !== viewer.playerId)
          : [...currentReady, viewer.playerId];

        const requiredIds = connectedSet
          ? pairIds.filter((id) => connectedSet.has(id))
          : pairIds;

        if (requiredIds.length === 2 && requiredIds.every((id) => nextReady.includes(id))) {
          return startExplainingTurn(state, state.teams, now);
        }
        return { ...state, readyPlayerIds: nextReady };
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
      if (state.config.format === 'solo') {
        if (state.soloPlayers.length < 2 || !state.activePair) {
          throw new HatRuleError('ERR_NOT_ENOUGH_PLAYERS', 'Для старта нужно минимум 2 игрока');
        }
        return startExplainingTurn(state, state.teams, now);
      }
      const activeTeam = getActiveTeam(state);
      const teams = activeTeam.memberIds.length > 0
        ? state.teams
        : movePlayerToTeam(state, viewer.playerId, activeTeam.id);
      return startExplainingTurn(state, teams, now);
    }

    case 'hat_set_active_turn': {
      if (!viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Передавать ход другой команде или игроку может только хост');
      }
      if (state.phase !== 'ready' && state.phase !== 'review') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Передать ход можно только перед началом хода или на разборе');
      }
      const rolled = state.phase === 'review' ? rollbackTurnScores(state) : { teams: state.teams, soloPlayers: state.soloPlayers };
      const durationMs = state.config.turnSeconds * 1000;

      if (state.config.format === 'solo') {
        if (rolled.soloPlayers.length < 2) {
          throw new HatRuleError('ERR_NOT_ENOUGH_PLAYERS', 'Для выбора хода нужно минимум 2 игрока');
        }
        const targetExplainerId = action.explainerId;
        if (!targetExplainerId || !rolled.soloPlayers.some((p) => p.id === targetExplainerId)) {
          throw new HatRuleError('ERR_INVALID_TEAM', 'Игрок не участвует в соло-партии');
        }
        let nextPair: HatSoloPair;
        let nextQueue = [...state.soloPairsQueue];
        if (state.activePair?.explainerId === targetExplainerId) {
          nextPair = state.activePair;
        } else {
          const idx = nextQueue.findIndex((p) => p.explainerId === targetExplainerId);
          if (idx >= 0) {
            nextPair = nextQueue[idx]!;
            nextQueue.splice(idx, 1);
          } else {
            const guesser = rolled.soloPlayers.find((p) => p.id !== targetExplainerId)!;
            nextPair = { explainerId: targetExplainerId, guesserId: guesser.id };
          }
          if (state.activePair) {
            nextQueue.push(state.activePair);
          }
        }
        return {
          ...state,
          phase: 'ready',
          soloPlayers: rolled.soloPlayers,
          activePair: nextPair,
          soloPairsQueue: nextQueue,
          readyPlayerIds: [],
          turnLog: [],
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
        };
      }

      if (!action.team) {
        throw new HatRuleError('ERR_INVALID_TEAM', 'Укажите команду для передачи хода');
      }
      ensureTeamExists(state, action.team);
      const nextIndex = rolled.teams.findIndex((t) => t.id === action.team);
      return {
        ...state,
        phase: 'ready',
        teams: rolled.teams,
        activeTeamIndex: nextIndex >= 0 ? nextIndex : state.activeTeamIndex,
        readyPlayerIds: [],
        turnLog: [],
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
      };
    }

    case 'hat_replay_turn': {
      if (!viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Переигрывать ход может только хост');
      }
      const allowed = state.phase === 'review' || (state.phase === 'explaining' && state.timer.paused);
      if (!allowed) {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Переиграть ход можно на паузе или во время разбора');
      }
      const rolled = rollbackTurnScores(state);
      // Если откатываем из explaining на паузе — текущее показанное слово тоже уходит в отбой.
      const afterPop = state.phase === 'explaining' && state.remainingWords.length > 0
        ? state.remainingWords.slice(1)
        : state.remainingWords;
      const deck = ensureDeckWords(state, afterPop);
      const durationMs = state.config.turnSeconds * 1000;

      return {
        ...state,
        phase: 'ready',
        teams: rolled.teams,
        soloPlayers: rolled.soloPlayers,
        remainingWords: deck.remainingWords,
        deckEpoch: deck.deckEpoch,
        readyPlayerIds: [],
        turnLog: [],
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
        ...appendJournal(state, 'HAT_TURN_REPLAYED', { format: state.config.format }, now),
      };
    }

    case 'hat_end_game': {
      if (!viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Завершить партию может только хост');
      }
      if (state.phase === 'finished') {
        return state;
      }
      const isSolo = state.config.format === 'solo';
      const winner = isSolo ? null : computeWinner(state.teams);
      const winnerPlayerIds = isSolo ? computeSoloWinners(state.soloPlayers) : [];

      return {
        ...state,
        phase: 'finished',
        winner,
        winnerPlayerIds,
        finishReason: 'host_ended',
        readyPlayerIds: [],
        reviewUnlockAt: 0,
        activeDispute: null,
        timer: {
          ...state.timer,
          paused: true,
          pausedRemainingMs: 0,
          endsAt: now,
        },
        ...nextCue(state, 'game_finished', now),
        ...appendJournal(
          state,
          'HAT_FINISHED',
          { winner: winner ?? (winnerPlayerIds.length > 1 ? 'draw' : 'solo'), reason: 'host_ended' },
          now,
        ),
      };
    }

    case 'hat_mark_word': {
      if (state.phase !== 'explaining') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Сейчас не фаза объяснения');
      }
      if (state.timer.paused) {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Таймер на паузе');
      }
      const explainerId = state.config.format === 'solo'
        ? (state.activePair?.explainerId ?? null)
        : resolveExplainerId(getActiveTeam(state));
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
      const scored = applyTurnLogScores(state, nextTurnLog);
      const cueKind: HatCueKind = action.outcome === 'guessed' ? 'word_guessed' : 'word_skipped';

      return {
        ...state,
        teams: scored.teams,
        soloPlayers: scored.soloPlayers,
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
      const isParticipant = state.config.format === 'solo'
        ? Boolean(
            state.activePair
            && (viewer.playerId === state.activePair.explainerId || viewer.playerId === state.activePair.guesserId),
          )
        : getActiveTeam(state).memberIds.includes(viewer.playerId);

      if (!viewer.isHost && !isParticipant) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Править ленту хода может активная сторона или хост');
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

      const scored = applyTurnLogScores(state, nextLog);

      return {
        ...state,
        teams: scored.teams,
        soloPlayers: scored.soloPlayers,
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

      let disputeTeam: HatTeamId | null = null;
      if (state.config.format === 'solo') {
        const isInSolo = state.soloPlayers.some((p) => p.id === viewer.playerId);
        const isInPair = Boolean(
          state.activePair
          && (viewer.playerId === state.activePair.explainerId || viewer.playerId === state.activePair.guesserId),
        );
        if (!isInSolo || isInPair) {
          throw new HatRuleError('ERR_FORBIDDEN', 'Оспорить слово может только игрок вне текущей пары');
        }
      } else {
        const activeTeam = getActiveTeam(state);
        const viewerTeam = state.teams.find((team) => team.memberIds.includes(viewer.playerId)) ?? null;
        if (!viewerTeam || viewerTeam.id === activeTeam.id) {
          throw new HatRuleError('ERR_FORBIDDEN', 'Оспорить слово может только игрок команды-соперника');
        }
        disputeTeam = activeTeam.id;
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
        team: disputeTeam,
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
        ...appendJournal(state, 'HAT_DISPUTE_FILED', { team: disputeTeam ?? 'solo' }, now),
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

      const scored = applyTurnLogScores(state, nextLog);

      return {
        ...state,
        teams: scored.teams,
        soloPlayers: scored.soloPlayers,
        turnLog: nextLog,
        activeDispute: null,
        ...nextCue(state, 'dispute_resolved', now),
        ...appendJournal(
          state,
          'HAT_DISPUTE_RESOLVED',
          { team: state.activeDispute.team ?? 'solo', upheld: action.uphold },
          now,
        ),
      };
    }

    case 'hat_finish_turn': {
      if (state.phase !== 'review') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Завершить ход можно только в фазе разбора');
      }
      if (state.activeDispute !== null) {
        throw new HatRuleError('ERR_DISPUTE_PENDING', 'Дождитесь решения Хоста по спору');
      }
      if (!viewer.isHost && now < state.reviewUnlockAt) {
        throw new HatRuleError('ERR_REVIEW_GRACE', 'Дайте соперникам пару секунд проверить ленту');
      }

      const durationMs = state.config.turnSeconds * 1000;
      const nextDeck = ensureDeckWords(state, state.remainingWords);

      if (state.config.format === 'solo') {
        const pair = state.activePair;
        const isPairMember = Boolean(
          pair && (viewer.playerId === pair.explainerId || viewer.playerId === pair.guesserId),
        );
        if (!viewer.isHost && !isPairMember) {
          throw new HatRuleError('ERR_FORBIDDEN', 'Завершить ход может участник пары или хост');
        }

        const updatedPlayers = state.soloPlayers.map((p) => (
          pair && p.id === pair.explainerId
            ? { ...p, turnsAsExplainer: p.turnsAsExplainer + 1 }
            : p
        ));

        if (!state.config.endless) {
          if (state.config.goalMode === 'score') {
            const reached = updatedPlayers.some((p) => p.score >= state.config.targetScore);
            if (reached) {
              const winnerPlayerIds = computeSoloWinners(updatedPlayers);
              return {
                ...state,
                phase: 'finished',
                soloPlayers: updatedPlayers,
                winner: null,
                winnerPlayerIds,
                finishReason: 'target_score',
                reviewUnlockAt: 0,
                activeDispute: null,
                ...nextCue(state, 'game_finished', now),
                ...appendJournal(state, 'HAT_FINISHED', { winner: 'solo', reason: 'target_score' }, now),
              };
            }
          } else if (state.config.goalMode === 'rounds' && state.soloPairsQueue.length === 0) {
            const winnerPlayerIds = computeSoloWinners(updatedPlayers);
            return {
              ...state,
              phase: 'finished',
              soloPlayers: updatedPlayers,
              winner: null,
              winnerPlayerIds,
              finishReason: 'rounds_complete',
              reviewUnlockAt: 0,
              activeDispute: null,
              ...nextCue(state, 'game_finished', now),
              ...appendJournal(state, 'HAT_FINISHED', { winner: 'solo', reason: 'rounds_complete' }, now),
            };
          }
        }

        let nextPair: HatSoloPair | null = null;
        let nextQueue: HatSoloPair[] = [];
        if (state.soloPairsQueue.length > 0) {
          nextPair = state.soloPairsQueue[0]!;
          nextQueue = state.soloPairsQueue.slice(1);
        } else {
          const freshCycle = buildSoloPairs(updatedPlayers.map((p) => p.id));
          nextPair = freshCycle[0] ?? null;
          nextQueue = freshCycle.slice(1);
        }

        return {
          ...state,
          phase: 'ready',
          turnNumber: state.turnNumber + 1,
          soloPlayers: updatedPlayers,
          activePair: nextPair,
          soloPairsQueue: nextQueue,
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
            { team: 'solo', delta: hatTurnDelta(state.turnLog) },
            now,
          ),
        };
      }

      const activeTeam = getActiveTeam(state);
      const explainerId = resolveExplainerId(activeTeam);
      if (!viewer.isHost && viewer.playerId !== explainerId) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Завершить ход может объясняющий или хост');
      }

      const updatedTeams = state.teams.map((team, idx) => (
        idx === state.activeTeamIndex
          ? { ...rotateExplainer(team), turnsCompleted: team.turnsCompleted + 1 }
          : team
      ));

      if (!state.config.endless) {
        if (state.config.goalMode === 'score') {
          const reachedTarget = updatedTeams.some((team) => team.score >= state.config.targetScore);
          if (reachedTarget) {
            const winner = computeWinner(updatedTeams);
            return {
              ...state,
              phase: 'finished',
              teams: updatedTeams,
              winner,
              winnerPlayerIds: [],
              finishReason: 'target_score',
              reviewUnlockAt: 0,
              activeDispute: null,
              ...nextCue(state, 'game_finished', now),
              ...appendJournal(state, 'HAT_FINISHED', { winner, reason: 'target_score' }, now),
            };
          }
        } else if (state.config.goalMode === 'rounds') {
          const nonEmpty = updatedTeams.filter((team) => team.memberIds.length > 0);
          if (nonEmpty.length > 0 && nonEmpty.every((team) => team.turnsCompleted >= state.config.targetRounds)) {
            const winner = computeWinner(nonEmpty);
            return {
              ...state,
              phase: 'finished',
              teams: updatedTeams,
              winner,
              winnerPlayerIds: [],
              finishReason: 'rounds_complete',
              reviewUnlockAt: 0,
              activeDispute: null,
              ...nextCue(state, 'game_finished', now),
              ...appendJournal(state, 'HAT_FINISHED', { winner, reason: 'rounds_complete' }, now),
            };
          }
        }
      }

      const nextTeamIndex = nextEligibleTeamIndex(updatedTeams, state.activeTeamIndex, state.config);

      return {
        ...state,
        phase: 'ready',
        turnNumber: state.turnNumber + 1,
        activeTeamIndex: nextTeamIndex,
        teams: updatedTeams,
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
  const isSolo = state.config.format === 'solo';
  const activeTeam = getActiveTeam(state);
  const activeExplainerId = isSolo
    ? (state.activePair?.explainerId ?? null)
    : resolveExplainerId(activeTeam);
  const activeGuesserId = isSolo
    ? (state.activePair?.guesserId ?? null)
    : null;

  const isExplainer = activeExplainerId !== null && viewer.playerId === activeExplainerId;
  const isInActiveSide = isSolo
    ? Boolean(
        state.activePair
        && (viewer.playerId === state.activePair.explainerId || viewer.playerId === state.activePair.guesserId),
      )
    : activeTeam.memberIds.includes(viewer.playerId);

  const viewerTeam = isSolo
    ? null
    : (state.teams.find((team) => team.memberIds.includes(viewer.playerId)) ?? null);
  const isInSolo = isSolo && state.soloPlayers.some((p) => p.id === viewer.playerId);

  // Секрет нельзя отдавать на паузе: сервер шлёт currentWord: null.
  const currentWord =
    state.phase === 'explaining' && isExplainer && !state.timer.paused
      ? (state.remainingWords[0] ?? null)
      : null;

  const connectedSet = viewer.connectedPlayerIds
    ? new Set(viewer.connectedPlayerIds)
    : null;

  const activeParticipantIds = isSolo
    ? (state.activePair ? [state.activePair.explainerId, state.activePair.guesserId] : [])
    : activeTeam.memberIds;

  // Честное число подключённых игроков активной стороны (0, если никого нет).
  const requiredReadyCount = connectedSet
    ? activeParticipantIds.filter((id) => connectedSet.has(id)).length
    : activeParticipantIds.length;

  const canToggleReady = state.phase === 'ready' && isInActiveSide && (isSolo ? state.soloPlayers.length >= 2 : true);
  const canForceStart = state.phase === 'ready' && viewer.isHost && (isSolo ? state.soloPlayers.length >= 2 : true);
  const canPause = state.phase === 'explaining' && viewer.isHost;
  const canHostPassTurn = viewer.isHost && (state.phase === 'ready' || state.phase === 'review');
  const canHostReplayTurn = viewer.isHost && (state.phase === 'review' || (state.phase === 'explaining' && state.timer.paused));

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
    && (viewer.isHost || isInActiveSide);
  const canFinishTurn =
    state.phase === 'review'
    && state.activeDispute === null
    && (viewer.isHost || (isSolo ? isInActiveSide : isExplainer));
  const canFileDispute =
    state.phase === 'review'
    && state.activeDispute === null
    && (isSolo ? (isInSolo && !isInActiveSide) : (viewerTeam !== null && viewerTeam.id !== activeTeam.id));

  const soloTargetTurns = !state.config.endless && state.config.goalMode === 'rounds' && state.soloPlayers.length >= 2
    ? state.soloPlayers.length - 1
    : null;

  return {
    format: state.config.format,
    phase: state.phase,
    config: state.config,
    turnNumber: state.turnNumber,
    activeTeam: activeTeam.id,
    activeExplainerId,
    activeGuesserId,
    teams: state.teams.map((team) => ({
      id: team.id,
      score: team.score,
      turnsCompleted: team.turnsCompleted,
      memberIds: [...team.memberIds],
      explainerId: resolveExplainerId(team),
    })),
    soloPlayers: state.soloPlayers.map((player) => ({
      id: player.id,
      score: player.score,
      turnsAsExplainer: player.turnsAsExplainer,
      targetTurns: soloTargetTurns,
    })),
    currentWordIndex: Math.max(1, state.turnWordsSeen),
    currentWord,
    isExplainer,
    readyPlayerIds: state.readyPlayerIds.filter((id) => activeParticipantIds.includes(id)),
    requiredReadyCount,
    canToggleReady,
    canForceStart,
    canPause,
    canHostPassTurn,
    canHostReplayTurn,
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
    turnGuesserDelta: hatSoloGuesserDelta(state.turnLog),
    timer: state.timer,
    winner: state.winner,
    winnerPlayerIds: state.winnerPlayerIds,
    finishReason: state.finishReason,
    lastCue: state.lastCue,
    journal: state.journal,
  };
}
