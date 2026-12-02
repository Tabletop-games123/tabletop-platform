import rawBasePack from './dictionary/cluekeys-base-ru-v6.json';

export type WordCategory =
  | 'nature'
  | 'culture'
  | 'everyday'
  | 'tech'
  | 'person'
  | 'abstract'
  | 'food'
  | 'place';

export type WordCluster =
  | 'food'
  | 'animal'
  | 'human'
  | 'building'
  | 'myth'
  | 'clothing'
  | 'plant'
  | 'sport'
  | 'body'
  | 'weapon'
  | 'music'
  | 'transport'
  | null;

export interface CluekeysWord {
  raw: string;
  norm: string;
  group: string;
  category: WordCategory;
  cluster: WordCluster;
  polysemy: boolean;
  ipm: number;
  zipf: number;
  range: number;
  dispersion: number;
  modern: boolean;
  wfLemmaZipf: number;
  naftalin: number;
  wiktSenses: number;
}

export interface WordPack {
  slug: string;
  gameId: 'cluekeys';
  version: number;
  language: string;
  title: string;
  source: string;
  filterRule: string;
  count: number;
  words: CluekeysWord[];
}

export const WORD_CATEGORIES: readonly WordCategory[] = [
  'nature', 'culture', 'everyday', 'tech', 'person', 'abstract', 'food', 'place',
];

export const WORD_CLUSTERS: readonly Exclude<WordCluster, null>[] = [
  'food', 'animal', 'human', 'building', 'myth', 'clothing',
  'plant', 'sport', 'body', 'weapon', 'music', 'transport',
];

const CATEGORY_SET = new Set<string>(WORD_CATEGORIES);
const CLUSTER_SET = new Set<string>(WORD_CLUSTERS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function asNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Word pack field "${field}" must be a finite number`);
  }
  return value;
}

function asBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`Word pack field "${field}" must be a boolean`);
  }
  return value;
}

function parseWord(input: unknown, index: number): CluekeysWord {
  if (!isRecord(input)) {
    throw new Error(`Word #${index} must be an object`);
  }
  const raw = input.raw;
  const norm = input.norm;
  const group = input.group;
  const category = input.category;
  const cluster = input.cluster;
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new Error(`Word #${index} has invalid raw value`);
  }
  if (typeof norm !== 'string' || norm.trim().length === 0) {
    throw new Error(`Word #${index} has invalid norm value`);
  }
  if (typeof group !== 'string' || group.trim().length === 0) {
    throw new Error(`Word #${index} has invalid group value`);
  }
  if (typeof category !== 'string' || !CATEGORY_SET.has(category)) {
    throw new Error(`Word #${index} has invalid category: ${String(category)}`);
  }
  if (cluster !== null && (typeof cluster !== 'string' || !CLUSTER_SET.has(cluster))) {
    throw new Error(`Word #${index} has invalid cluster: ${String(cluster)}`);
  }
  return {
    raw,
    norm,
    group,
    category: category as WordCategory,
    cluster: cluster as WordCluster,
    polysemy: asBoolean(input.polysemy, 'polysemy'),
    ipm: asNumber(input.ipm, 'ipm'),
    zipf: asNumber(input.zipf, 'zipf'),
    range: asNumber(input.range, 'range'),
    dispersion: asNumber(input.dispersion, 'dispersion'),
    modern: asBoolean(input.modern, 'modern'),
    wfLemmaZipf: asNumber(input.wfLemmaZipf, 'wfLemmaZipf'),
    naftalin: asNumber(input.naftalin, 'naftalin'),
    wiktSenses: asNumber(input.wiktSenses, 'wiktSenses'),
  };
}

export function validateWordPack(input: unknown): WordPack {
  if (!isRecord(input)) {
    throw new Error('Word pack must be an object');
  }
  if (input.gameId !== 'cluekeys') {
    throw new Error('Word pack gameId must be "cluekeys"');
  }
  if (input.slug !== 'cluekeys-base-ru') {
    throw new Error('Unexpected base word pack slug');
  }
  if (!Array.isArray(input.words)) {
    throw new Error('Word pack words must be an array');
  }
  const words = input.words.map(parseWord);
  if (input.count !== words.length) {
    throw new Error(`Word pack count ${String(input.count)} does not match words ${words.length}`);
  }
  const norms = new Set<string>();
  const raws = new Set<string>();
  for (const word of words) {
    if (norms.has(word.norm)) throw new Error(`Duplicate norm in word pack: ${word.norm}`);
    if (raws.has(word.raw)) throw new Error(`Duplicate raw in word pack: ${word.raw}`);
    norms.add(word.norm);
    raws.add(word.raw);
  }
  return {
    slug: input.slug,
    gameId: 'cluekeys',
    version: asNumber(input.version, 'version'),
    language: String(input.language ?? 'ru'),
    title: String(input.title ?? ''),
    source: String(input.source ?? ''),
    filterRule: String(input.filterRule ?? ''),
    count: words.length,
    words,
  };
}

export const DEFAULT_WORD_PACK = validateWordPack(rawBasePack);
export const DEFAULT_PACK_SLUGS = [DEFAULT_WORD_PACK.slug] as const;
export const DEFAULT_PACK_SLUG = DEFAULT_WORD_PACK.slug;

const PACKS = new Map<string, WordPack>([[DEFAULT_WORD_PACK.slug, DEFAULT_WORD_PACK]]);

export function getWordPack(slug: string): WordPack {
  const pack = PACKS.get(slug);
  if (!pack) {
    throw new Error(`Unknown word pack: ${slug}`);
  }
  return pack;
}

export function loadWordPacks(slugs: readonly string[] = DEFAULT_PACK_SLUGS): WordPack[] {
  return slugs.map(getWordPack);
}
