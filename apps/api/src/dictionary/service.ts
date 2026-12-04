import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import Az from 'az';
import {
  DICTIONARY_IDS,
  normalizeDictionaryWord,
  toDictionaryIndexKey,
  type DictionaryCheckResult,
  type DictionaryFlags,
  type DictionaryId,
  type DictionaryLemmaMatch,
} from '@tabletop/shared';

const BIT_KUZNETSOV = 1;
const BIT_OZHEGOV = 2;
const BIT_RAN = 4;

const CYRILLIC_LEMMA_RE = /^[а-яё]+(?:-[а-яё]+)*$/u;

export interface AcademicDictionaryIndex {
  entries: Map<string, number>;
  mode: 'fixture' | 'full';
  loadedDictionaries: DictionaryId[];
  filePath: string;
}

function defaultIndexCandidates(): string[] {
  const candidates: string[] = [];
  if (process.env.DICTIONARY_INDEX_PATH) {
    candidates.push(path.resolve(process.cwd(), process.env.DICTIONARY_INDEX_PATH));
  }
  candidates.push(
    path.resolve(import.meta.dirname, '../../data/dictionaries/academic-ru-index.tsv'),
    path.resolve(import.meta.dirname, '../data/dictionaries/academic-ru-index.tsv'),
    path.resolve(process.cwd(), 'apps/api/data/dictionaries/academic-ru-index.tsv'),
    path.resolve(process.cwd(), 'data/dictionaries/academic-ru-index.tsv'),
  );
  return candidates;
}

export function resolveAcademicIndexPath(customPath?: string): string {
  if (customPath) {
    return customPath;
  }
  for (const candidate of defaultIndexCandidates()) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return defaultIndexCandidates()[0]!;
}

export function loadAcademicIndex(customPath?: string): AcademicDictionaryIndex {
  const filePath = resolveAcademicIndexPath(customPath);
  const entries = new Map<string, number>();
  let mode: 'fixture' | 'full' = 'fixture';
  let parsedLoaded: DictionaryId[] | null = null;
  let observedMask = 0;

  if (!existsSync(filePath)) {
    return { entries, mode, loadedDictionaries: [], filePath };
  }

  const raw = readFileSync(filePath, 'utf8');
  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('#')) {
      const modeMatch = trimmed.match(/^#\s*mode:\s*(fixture|full)\b/i);
      if (modeMatch?.[1]) {
        mode = modeMatch[1].toLowerCase() === 'full' ? 'full' : 'fixture';
      }
      const loadedMatch = trimmed.match(/^#\s*loaded:\s*(.*)$/i);
      if (loadedMatch && loadedMatch[1] !== undefined) {
        const list = loadedMatch[1]
          .split(',')
          .map((item) => item.trim().toLowerCase())
          .filter((item): item is DictionaryId => (DICTIONARY_IDS as readonly string[]).includes(item));
        parsedLoaded = DICTIONARY_IDS.filter((id) => list.includes(id));
      }
      continue;
    }

    const tabIndex = trimmed.indexOf('\t');
    if (tabIndex <= 0) continue;
    const key = toDictionaryIndexKey(trimmed.slice(0, tabIndex));
    const mask = Number.parseInt(trimmed.slice(tabIndex + 1).trim(), 10);
    if (!key || !Number.isFinite(mask) || mask <= 0) continue;
    const safeMask = mask & 7;
    observedMask |= safeMask;
    entries.set(key, (entries.get(key) ?? 0) | safeMask);
  }

  const loadedDictionaries = parsedLoaded ?? (
    observedMask > 0
      ? DICTIONARY_IDS.filter((id) => {
          const bit = id === 'kuznetsov' ? BIT_KUZNETSOV : id === 'ozhegov' ? BIT_OZHEGOV : BIT_RAN;
          return (observedMask & bit) !== 0;
        })
      : [...DICTIONARY_IDS]
  );

  return { entries, mode, loadedDictionaries, filePath };
}

function maskToFlags(mask: number): DictionaryFlags {
  return {
    kuznetsov: (mask & BIT_KUZNETSOV) !== 0,
    ozhegov: (mask & BIT_OZHEGOV) !== 0,
    ran: (mask & BIT_RAN) !== 0,
  };
}

function countFlags(flags: DictionaryFlags): number {
  return Number(flags.kuznetsov) + Number(flags.ozhegov) + Number(flags.ran);
}

let morphInitPromise: Promise<void> | null = null;

function ensureAzMorphInitialized(): Promise<void> {
  if (morphInitPromise) {
    return morphInitPromise;
  }

  morphInitPromise = new Promise<void>((resolve, reject) => {
    try {
      const require = createRequire(import.meta.url);
      const azPkgPath = require.resolve('az/package.json');
      const dictsDir = path.join(path.dirname(azPkgPath), 'dicts');
      Az.Morph.init(dictsDir, (err) => {
        if (err) {
          morphInitPromise = null;
          reject(err);
          return;
        }
        resolve();
      });
    } catch (error) {
      morphInitPromise = null;
      reject(error);
    }
  });

  return morphInitPromise;
}

function addCandidate(
  target: string[],
  seenKeys: Set<string>,
  rawLemma: string | undefined,
): void {
  if (!rawLemma) return;
  const normalized = normalizeDictionaryWord(rawLemma);
  if (!normalized || normalized === 'undefined' || !CYRILLIC_LEMMA_RE.test(normalized)) {
    return;
  }
  const key = toDictionaryIndexKey(normalized);
  if (seenKeys.has(key)) {
    return;
  }
  seenKeys.add(key);
  target.push(normalized);
}

export class DictionaryService {
  private readonly index: AcademicDictionaryIndex;

  constructor(options?: { indexPath?: string; index?: AcademicDictionaryIndex }) {
    this.index = options?.index ?? loadAcademicIndex(options?.indexPath);
  }

  get indexMode(): 'fixture' | 'full' {
    return this.index.mode;
  }

  get loadedDictionaries(): DictionaryId[] {
    return [...this.index.loadedDictionaries];
  }

  get size(): number {
    return this.index.entries.size;
  }

  async ready(): Promise<void> {
    await ensureAzMorphInitialized();
  }

  async checkWord(rawInput: string): Promise<DictionaryCheckResult> {
    await this.ready();

    const input = rawInput.trim();
    const normalized = normalizeDictionaryWord(input);
    const inputKey = toDictionaryIndexKey(normalized);

    const parses = Az.Morph(normalized);
    const dictionaryLemmas: string[] = [];
    const seenDictKeys = new Set<string>();
    const predictedLemmas: string[] = [];
    const seenPredKeys = new Set<string>();

    for (const parse of parses) {
      let lemmaWord: string | undefined;
      try {
        lemmaWord = parse.normalize().word;
      } catch {
        continue;
      }
      if (!lemmaWord || lemmaWord === 'undefined') {
        continue;
      }
      if (parse.parser === 'Dictionary') {
        addCandidate(dictionaryLemmas, seenDictKeys, lemmaWord);
      } else if (parse.parser === 'PrefixKnown' || parse.parser === 'SuffixKnown') {
        addCandidate(predictedLemmas, seenPredKeys, lemmaWord);
      }
    }

    const candidates: string[] = [];
    const seenCandidateKeys = new Set<string>();

    if (dictionaryLemmas.length > 0) {
      if (this.index.entries.has(inputKey) && !seenDictKeys.has(inputKey)) {
        addCandidate(candidates, seenCandidateKeys, normalized);
      }
      for (const lemma of dictionaryLemmas) {
        addCandidate(candidates, seenCandidateKeys, lemma);
      }
    } else {
      if (this.index.entries.has(inputKey)) {
        addCandidate(candidates, seenCandidateKeys, normalized);
      }
      for (const lemma of predictedLemmas) {
        if (this.index.entries.has(toDictionaryIndexKey(lemma))) {
          addCandidate(candidates, seenCandidateKeys, lemma);
        }
      }
      if (candidates.length === 0) {
        addCandidate(candidates, seenCandidateKeys, normalized);
      }
    }

    const lemmaMatches: DictionaryLemmaMatch[] = candidates
      .map((lemma) => {
        const mask = this.index.entries.get(toDictionaryIndexKey(lemma)) ?? 0;
        const dictionaries = maskToFlags(mask);
        const foundCount = countFlags(dictionaries);
        return {
          lemma,
          dictionaries,
          foundCount,
          isAllowed: foundCount > 0,
        };
      })
      .sort((a, b) => {
        if (a.isAllowed !== b.isAllowed) {
          return a.isAllowed ? -1 : 1;
        }
        return b.foundCount - a.foundCount;
      });

    let combinedMask = 0;
    for (const match of lemmaMatches) {
      if (match.dictionaries.kuznetsov) combinedMask |= BIT_KUZNETSOV;
      if (match.dictionaries.ozhegov) combinedMask |= BIT_OZHEGOV;
      if (match.dictionaries.ran) combinedMask |= BIT_RAN;
    }

    const dictionaries = maskToFlags(combinedMask);
    const foundCount = countFlags(dictionaries);

    return {
      input,
      normalized,
      lemmas: lemmaMatches.map((match) => match.lemma),
      dictionaries,
      loadedDictionaries: [...this.index.loadedDictionaries],
      isAllowed: foundCount > 0,
      foundCount,
      lemmaMatches,
      indexMode: this.index.mode,
    };
  }
}

let sharedDictionary: DictionaryService | null = null;

export function getSharedDictionaryService(): DictionaryService {
  if (!sharedDictionary) {
    sharedDictionary = new DictionaryService();
  }
  return sharedDictionary;
}
