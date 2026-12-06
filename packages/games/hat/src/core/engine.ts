import {
  DEFAULT_HAT_CONFIG,
  HAT_TEAM_ORDER,
  HatRuleError,
  type HatAction,
  type HatConfig,
  type HatCueKind,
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

export function normalizeHatConfig(raw?: Partial<HatConfig>): HatConfig {
  const teamCount = raw?.teamCount === 3 || raw?.teamCount === 4 ? raw.teamCount : raw?.teamCount === 2 ? 2 : DEFAULT_HAT_CONFIG.teamCount;
  const turnSeconds = clampInt(raw?.turnSeconds ?? DEFAULT_HAT_CONFIG.turnSeconds, 20, 120);
  const hatSize = clampInt(raw?.hatSize ?? DEFAULT_HAT_CONFIG.hatSize, 15, 80);
  const targetScore = clampInt(raw?.targetScore ?? DEFAULT_HAT_CONFIG.targetScore, 10, 100);
  const skipPenalty: 0 | -1 = raw?.skipPenalty === 0 ? 0 : -1;
  const roundsMode = raw?.roundsMode === 'free_score' ? 'free_score' : 'classic_3';

  return {
    teamCount,
    turnSeconds,
    hatSize,
    targetScore,
    skipPenalty,
    roundsMode,
  };
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function getHatRoundTitle(round: 1 | 2 | 3): string {
  if (round === 1) return 'Словами';
  if (round === 2) return 'Жестами';
  return 'Одним словом';
}

export function hatOutcomeDelta(outcome: HatWordOutcome, skipPenalty: 0 | -1): number {
  if (outcome === 'guessed') return 1;
  if (outcome === 'skipped') return skipPenalty;
  return 0;
}

export function hatTurnDelta(entries: readonly HatTurnLogEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.delta, 0);
}

function buildWordsPool(customWords: readonly string[] | undefined, hatSize: number, seed: number): string[] {
  const source = customWords && customWords.length >= 15 ? customWords : DEFAULT_HAT_WORDS;
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of source) {
    const clean = raw.trim().toUpperCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    unique.push(clean);
  }
  const shuffled = shuffleDeterministic(unique, seed);
  return shuffled.slice(0, Math.min(hatSize, shuffled.length));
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
  const allWords = buildWordsPool(options.words, config.hatSize, options.seed);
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
    config,
    phase: 'ready',
    round: 1,
    turnNumber: 1,
    activeTeamIndex: 0,
    teams: makeTeams(config.teamCount, options.initialTeams),
    allWords,
    remainingWords: [...allWords],
    turnWordsSeen: 0,
    turnBaseScore: 0,
    turnLog: [],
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

function enterReview(state: HatState, cueKind: HatCueKind, now: number, timeoutEntry?: HatTurnLogEntry): HatState {
  const turnLog = timeoutEntry ? [...state.turnLog, timeoutEntry] : state.turnLog;
  // При таймауте текущее слово остаётся в шляпе, но уходит в конец колоды.
  let remainingWords = state.remainingWords;
  if (timeoutEntry && remainingWords.length > 1) {
    const [first, ...rest] = remainingWords;
    remainingWords = [...rest, first!];
  }
  return {
    ...state,
    phase: 'review',
    remainingWords,
    turnLog,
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
  const nextIndex = (state.activeTeamIndex + 1) % state.teams.length;
  const durationMs = state.config.turnSeconds * 1000;
  return {
    ...state,
    phase: 'ready',
    activeTeamIndex: nextIndex,
    turnNumber: state.turnNumber + 1,
    turnWordsSeen: 0,
    turnLog: [],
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
      return { ...state, teams: movePlayerToTeam(state, targetId, action.team) };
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
      return { ...state, teams };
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
      return { ...state, teams };
    }

    case 'hat_configure': {
      if (!viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Настройки «Шляпы» меняет только хост');
      }
      const nextConfig = normalizeHatConfig({
        ...state.config,
        ...(action.teamCount !== undefined ? { teamCount: action.teamCount } : {}),
        ...(action.turnSeconds !== undefined ? { turnSeconds: action.turnSeconds } : {}),
        ...(action.hatSize !== undefined ? { hatSize: action.hatSize } : {}),
        ...(action.targetScore !== undefined ? { targetScore: action.targetScore } : {}),
        ...(action.skipPenalty !== undefined ? { skipPenalty: action.skipPenalty } : {}),
        ...(action.roundsMode !== undefined ? { roundsMode: action.roundsMode } : {}),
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

    case 'hat_start_turn': {
      if (state.phase !== 'ready') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Ход уже идёт или ожидает подтверждения');
      }
      if (state.remainingWords.length === 0) {
        throw new HatRuleError('ERR_EMPTY_HAT', 'В шляпе не осталось слов');
      }
      const activeTeam = getActiveTeam(state);
      const explainerId = resolveExplainerId(activeTeam);
      if (explainerId && viewer.playerId !== explainerId && !viewer.isHost) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Начать ход может объясняющий или хост');
      }
      // Если в команде ещё никого нет — стартующий становится объясняющим (и уходит из других команд).
      const teams = explainerId
        ? state.teams
        : movePlayerToTeam(state, viewer.playerId, activeTeam.id);

      const durationMs = state.config.turnSeconds * 1000;
      return {
        ...state,
        teams,
        phase: 'explaining',
        turnBaseScore: activeTeam.score,
        turnWordsSeen: 1,
        turnLog: [],
        timer: {
          durationMs,
          endsAt: now + durationMs,
          paused: false,
          pausedRemainingMs: null,
        },
        ...nextCue(state, 'turn_started', now),
        ...appendJournal(state, 'HAT_TURN_STARTED', { team: activeTeam.id, round: state.round }, now),
      };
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
      if (state.remainingWords.length === 0) {
        return enterReview(state, 'turn_timeout', now);
      }
      if (action.outcome === 'skipped' && state.remainingWords.length <= 1) {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Это последнее слово в шляпе — его нельзя пропустить');
      }

      const [word, ...rest] = state.remainingWords;
      const delta = hatOutcomeDelta(action.outcome, state.config.skipPenalty);
      const entry: HatTurnLogEntry = {
        id: `t${state.turnNumber}-w${state.turnLog.length + 1}`,
        word: word!,
        outcome: action.outcome,
        delta,
        wordNumber: state.turnWordsSeen,
        at: now,
      };

      const nextRemaining = action.outcome === 'guessed'
        ? rest
        : [...rest, word!];

      const nextTurnLog = [...state.turnLog, entry];
      const teams = state.teams.map((team, index) => (
        index === state.activeTeamIndex
          ? { ...team, score: Math.max(0, state.turnBaseScore + hatTurnDelta(nextTurnLog)) }
          : team
      ));
      const cueKind: HatCueKind = action.outcome === 'guessed' ? 'word_guessed' : 'word_skipped';

      const updated: HatState = {
        ...state,
        teams,
        remainingWords: nextRemaining,
        turnLog: nextTurnLog,
        turnWordsSeen: nextRemaining.length > 0 ? state.turnWordsSeen + 1 : state.turnWordsSeen,
        ...nextCue(state, cueKind, now),
      };

      if (nextRemaining.length === 0) {
        return enterReview(updated, 'word_guessed', now);
      }
      return updated;
    }

    case 'hat_toggle_pause': {
      if (state.phase !== 'explaining') {
        throw new HatRuleError('ERR_INVALID_PHASE', 'Пауза доступна только во время хода');
      }
      const activeTeam = getActiveTeam(state);
      const explainerId = resolveExplainerId(activeTeam);
      if (!viewer.isHost && viewer.playerId !== explainerId) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Паузу может ставить объясняющий или хост');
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
      const activeTeam = getActiveTeam(state);
      const explainerId = resolveExplainerId(activeTeam);
      if (!viewer.isHost && viewer.playerId !== explainerId) {
        throw new HatRuleError('ERR_FORBIDDEN', 'Править ленту хода может объясняющий или хост');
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

      // Синхронизируем наличие слова в шляпе.
      let remainingWords = [...state.remainingWords];
      const wasGuessed = prevEntry.outcome === 'guessed';
      const nowGuessed = action.outcome === 'guessed';
      if (wasGuessed && !nowGuessed) {
        if (!remainingWords.includes(prevEntry.word)) {
          remainingWords.push(prevEntry.word);
        }
      } else if (!wasGuessed && nowGuessed) {
        remainingWords = remainingWords.filter((w) => w !== prevEntry.word);
      }

      const teams = state.teams.map((team, i) => (
        i === state.activeTeamIndex
          ? { ...team, score: Math.max(0, state.turnBaseScore + hatTurnDelta(nextLog)) }
          : team
      ));

      return {
        ...state,
        teams,
        remainingWords,
        turnLog: nextLog,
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

      // Проверяем достижение целевого счёта.
      const reachedTarget = state.teams.some((team) => team.score >= state.config.targetScore);
      if (reachedTarget) {
        const winner = computeWinner(state.teams);
        return {
          ...state,
          phase: 'finished',
          winner,
          finishReason: 'target_score',
          ...nextCue(state, 'game_finished', now),
          ...appendJournal(state, 'HAT_FINISHED', { winner, reason: 'target_score' }, now),
        };
      }

      // Если слова в шляпе закончились:
      let nextRound = state.round;
      let nextRemaining = state.remainingWords;
      let cueKind: HatCueKind = 'turn_finished';

      if (nextRemaining.length === 0) {
        if (state.config.roundsMode === 'classic_3' && state.round < 3) {
          nextRound = (state.round + 1) as 1 | 2 | 3;
          nextRemaining = shuffleDeterministic(state.allWords, (state.seed ^ Math.imul(nextRound, 0x9e3779b9)) >>> 0);
          cueKind = 'round_changed';
        } else if (state.config.roundsMode === 'classic_3' && state.round === 3) {
          const winner = computeWinner(state.teams);
          return {
            ...state,
            phase: 'finished',
            winner,
            finishReason: 'rounds_complete',
            ...nextCue(state, 'game_finished', now),
            ...appendJournal(state, 'HAT_FINISHED', { winner, reason: 'rounds_complete' }, now),
          };
        } else {
          // free_score: перетасовываем колоду и продолжаем до targetScore
          nextRemaining = shuffleDeterministic(state.allWords, (state.seed ^ Math.imul(state.turnNumber + 1, 0x9e3779b9)) >>> 0);
          cueKind = 'round_changed';
        }
      }

      const rotatedTeams = state.teams.map((team, idx) => (
        idx === state.activeTeamIndex ? rotateExplainer(team) : team
      ));
      const nextTeamIndex = nextNonEmptyTeamIndex(rotatedTeams, state.activeTeamIndex);
      const durationMs = state.config.turnSeconds * 1000;

      return {
        ...state,
        phase: 'ready',
        round: nextRound,
        turnNumber: state.turnNumber + 1,
        activeTeamIndex: nextTeamIndex,
        teams: rotatedTeams,
        remainingWords: nextRemaining,
        turnWordsSeen: 0,
        timer: {
          durationMs,
          endsAt: now + durationMs,
          paused: true,
          pausedRemainingMs: durationMs,
        },
        ...nextCue(state, cueKind, now),
        ...appendJournal(
          state,
          'HAT_TURN_FINISHED',
          { team: activeTeam.id, delta: hatTurnDelta(state.turnLog), nextRound },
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
  // Секрет нельзя отдавать на паузе: сервер шлёт currentWord: null, а не прячет слово CSS-шторкой.
  const currentWord =
    state.phase === 'explaining' && isExplainer && !state.timer.paused
      ? (state.remainingWords[0] ?? null)
      : null;

  const canStartTurn =
    state.phase === 'ready'
    && state.remainingWords.length > 0
    && (activeExplainerId === null || isExplainer || viewer.isHost);

  const canPause = state.phase === 'explaining' && (isExplainer || viewer.isHost);
  const canSkip =
    state.phase === 'explaining' && isExplainer && !state.timer.paused && state.remainingWords.length > 1;
  const canReviewEdit = state.phase === 'review' && (isExplainer || viewer.isHost);
  const canFinishTurn = state.phase === 'review' && (isExplainer || viewer.isHost);

  return {
    phase: state.phase,
    config: state.config,
    round: state.round,
    totalRounds: state.config.roundsMode === 'classic_3' ? 3 : 1,
    turnNumber: state.turnNumber,
    activeTeam: activeTeam.id,
    activeExplainerId,
    teams: state.teams.map((team) => ({
      id: team.id,
      score: team.score,
      memberIds: [...team.memberIds],
      explainerId: resolveExplainerId(team),
    })),
    wordsRemaining: state.remainingWords.length,
    wordsTotal: state.allWords.length,
    currentWordIndex: Math.max(1, state.allWords.length - state.remainingWords.length + 1),
    currentWord,
    isExplainer,
    canStartTurn,
    canPause,
    canSkip,
    canReviewEdit,
    canFinishTurn,
    turnLog: state.turnLog,
    turnDelta: hatTurnDelta(state.turnLog),
    timer: state.timer,
    winner: state.winner,
    finishReason: state.finishReason,
    lastCue: state.lastCue,
    journal: state.journal,
  };
}
