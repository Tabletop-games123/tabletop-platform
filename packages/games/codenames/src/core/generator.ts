import { mulberry32, shuffled, type RandomSource } from './prng';
import type { CluekeysWord, WordCategory, WordCluster, WordPack } from './word-packs';

export type GenerationMode = 'casual' | 'advanced';
export type TeamId = 'red' | 'blue';
export type CardRole = TeamId | 'neutral' | 'assassin';

export const ROLE_LAYOUT = {
  startingTeam: 10,
  otherTeam: 9,
  neutral: 5,
  assassin: 1,
} as const;

export const RECENT_NORMS_LIMIT = 1200;
export const GENERATOR_BOARD_SIZE = 25;

export interface GenerateBoardInput {
  packs: readonly WordPack[];
  mode: GenerationMode;
  startingTeam: TeamId;
  layout?: { starting: number; second: number };
  recentNorms?: readonly string[] | Set<string>;
  seed?: string | number;
}

export interface BoardCell {
  index: number;
  word: CluekeysWord;
  role: CardRole;
}

export interface GenerateBoardOutput {
  board: BoardCell[];
  mode: GenerationMode;
  startingTeam: TeamId;
  roleCounts: {
    red: number;
    blue: number;
    neutral: number;
    assassin: number;
  };
  usedFallbackLevel: number;
}

export interface RejectedPoolOptions {
  /** Уровень fallback 0..5; 5 — только жёсткая антиколлизия по group. */
  level?: number;
}

function seedNumber(seed: string | number | undefined): number {
  if (typeof seed === 'number' && Number.isFinite(seed)) return seed >>> 0;
  if (typeof seed === 'string' && seed.length > 0) {
    let hash = 2166136261;
    for (let index = 0; index < seed.length; index += 1) {
      hash ^= seed.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }
  return 0x9e3779b9;
}

function polyRange(mode: GenerationMode): readonly [number, number] {
  return mode === 'advanced' ? [7, 11] : [5, 9];
}

function excludeNorms(words: readonly CluekeysWord[], recent: readonly string[]): CluekeysWord[] {
  let excluded = new Set(recent);
  let pool = words.filter((word) => !excluded.has(word.norm));
  if (pool.length < 25) {
    excluded = new Set(recent.slice(-50));
    pool = words.filter((word) => !excluded.has(word.norm));
  }
  return pool;
}

function mergePacks(packs: readonly WordPack[]): CluekeysWord[] {
  const seen = new Set<string>();
  const result: CluekeysWord[] = [];
  for (const pack of packs) {
    for (const word of pack.words) {
      if (seen.has(word.norm)) continue;
      seen.add(word.norm);
      result.push(word);
    }
  }
  return result;
}

interface SelectOptions {
  level: number;
  mode: GenerationMode;
  rng: RandomSource;
  recent: readonly string[];
}

function selectWords(
  packs: readonly WordPack[],
  options: SelectOptions,
): CluekeysWord[] {
  const baseWords = mergePacks(packs);
  if (baseWords.length < GENERATOR_BOARD_SIZE) {
    throw new Error('INSUFFICIENT_UNIQUE_GROUPS');
  }
  const recent = options.level >= 4 ? options.recent.slice(-25) : options.recent;
  const pool = excludeNorms(baseWords, recent);
  const uniqueGroups = new Set(pool.map((word) => word.group));
  if (options.level >= 5 && uniqueGroups.size < GENERATOR_BOARD_SIZE) {
    throw new Error('INSUFFICIENT_UNIQUE_GROUPS');
  }
  const ordered = shuffled(pool, options.rng);
  const selected: CluekeysWord[] = [];
  const usedGroups = new Set<string>();
  const clusterCounts = new Map<WordCluster, number>();
  const categoryCounts = new Map<WordCategory, number>();
  const [minPoly, maxPoly] = polyRange(options.mode);
  let polyCount = 0;

  for (const word of ordered) {
    if (selected.length >= GENERATOR_BOARD_SIZE) break;
    if (usedGroups.has(word.group)) continue;
    if (options.level < 3 && word.cluster !== null && (clusterCounts.get(word.cluster) ?? 0) >= 3) continue;
    if (options.level === 3 && word.cluster !== null && (clusterCounts.get(word.cluster) ?? 0) >= 5) continue;
    if (options.level < 2 && (categoryCounts.get(word.category) ?? 0) >= 6) continue;
    if (options.level < 1) {
      const remainingSlots = GENERATOR_BOARD_SIZE - selected.length - 1;
      const needPolysemy = polyCount + remainingSlots <= minPoly;
      if (word.polysemy && polyCount >= maxPoly) continue;
      if (!word.polysemy && needPolysemy) continue;
    }

    selected.push(word);
    usedGroups.add(word.group);
    if (word.cluster !== null) {
      clusterCounts.set(word.cluster, (clusterCounts.get(word.cluster) ?? 0) + 1);
    }
    categoryCounts.set(word.category, (categoryCounts.get(word.category) ?? 0) + 1);
    if (word.polysemy) polyCount += 1;
  }

  if (selected.length < GENERATOR_BOARD_SIZE) {
    return selected;
  }
  if (options.level < 1 && (polyCount < minPoly || polyCount > maxPoly)) {
    return [];
  }
  return selected;
}

function roleList(
  startingTeam: TeamId,
  layout: { starting: number; second: number } = {
    starting: ROLE_LAYOUT.startingTeam,
    second: ROLE_LAYOUT.otherTeam,
  },
): CardRole[] {
  const otherTeam: TeamId = startingTeam === 'red' ? 'blue' : 'red';
  const neutralCount = Math.max(0, GENERATOR_BOARD_SIZE - 1 - layout.starting - layout.second);
  return [
    ...Array.from({ length: layout.starting }, () => startingTeam),
    ...Array.from({ length: layout.second }, () => otherTeam),
    ...Array.from({ length: neutralCount }, () => 'neutral' as const),
    ...Array.from({ length: ROLE_LAYOUT.assassin }, () => 'assassin' as const),
  ];
}

function hasVacuum(roles: readonly CardRole[], words: readonly CluekeysWord[], startingTeam: TeamId): boolean {
  const otherTeam: TeamId = startingTeam === 'red' ? 'blue' : 'red';
  const byCluster = new Map<string, { total: number; starting: number; other: number }>();
  for (let index = 0; index < words.length; index += 1) {
    const cluster = words[index]?.cluster;
    if (cluster === null || cluster === undefined) continue;
    const entry = byCluster.get(cluster) ?? { total: 0, starting: 0, other: 0 };
    entry.total += 1;
    if (roles[index] === startingTeam) entry.starting += 1;
    if (roles[index] === otherTeam) entry.other += 1;
    byCluster.set(cluster, entry);
  }
  for (const entry of byCluster.values()) {
    if (entry.total === 3 && (entry.starting === 3 || entry.other === 3)) return true;
  }
  return false;
}

function colorize(
  words: readonly CluekeysWord[],
  mode: GenerationMode,
  startingTeam: TeamId,
  rng: RandomSource,
  layout?: { starting: number; second: number },
): CardRole[] {
  const roles = roleList(startingTeam, layout);
  if (mode === 'advanced' || rng() < 0.3) {
    return shuffled(roles, rng);
  }
  let last = shuffled(roles, rng);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    last = shuffled(roles, rng);
    if (!hasVacuum(last, words, startingTeam)) return last;
  }
  return last;
}

export function generateBoard(input: GenerateBoardInput): GenerateBoardOutput {
  const rng = mulberry32(seedNumber(input.seed));
  const levelOrder = [0, 1, 2, 3, 4, 5];
  let words: CluekeysWord[] = [];
  let usedFallbackLevel = 0;
  for (const level of levelOrder) {
    usedFallbackLevel = level;
    words = selectWords(input.packs, {
      level,
      mode: input.mode,
      rng,
      recent: [...(input.recentNorms ?? [])],
    });
    if (words.length === GENERATOR_BOARD_SIZE) break;
  }
  if (words.length !== GENERATOR_BOARD_SIZE) {
    throw new Error('INSUFFICIENT_UNIQUE_GROUPS');
  }

  const roles = colorize(words, input.mode, input.startingTeam, rng, input.layout);
  const board = words.map((word, index): BoardCell => ({
    index,
    word,
    role: roles[index] ?? 'neutral',
  }));
  const roleCounts = {
    red: board.filter((cell) => cell.role === 'red').length,
    blue: board.filter((cell) => cell.role === 'blue').length,
    neutral: board.filter((cell) => cell.role === 'neutral').length,
    assassin: board.filter((cell) => cell.role === 'assassin').length,
  };
  return {
    board,
    mode: input.mode,
    startingTeam: input.startingTeam,
    roleCounts,
    usedFallbackLevel,
  };
}

export function pushRecentNorms(
  current: readonly string[],
  next: readonly string[],
  limit = RECENT_NORMS_LIMIT,
): string[] {
  return [...current, ...next].slice(-limit);
}

/** Для будущей телеметрии: чистый снимок показанных/открытых/нераскрытых слов. */
export interface BoardTelemetry {
  shown: readonly string[];
  revealed: readonly string[];
  unopened: readonly string[];
}

export function boardTelemetry(
  cells: readonly { word: CluekeysWord; role: CardRole }[],
  revealedNorms: readonly string[],
): BoardTelemetry {
  const revealed = new Set(revealedNorms);
  return {
    shown: cells.map((cell) => cell.word.norm),
    revealed: cells.filter((cell) => revealed.has(cell.word.norm)).map((cell) => cell.word.norm),
    unopened: cells.filter((cell) => !revealed.has(cell.word.norm)).map((cell) => cell.word.norm),
  };
}
