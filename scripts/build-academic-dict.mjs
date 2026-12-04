#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_RAW_DIR = path.join(ROOT_DIR, 'apps', 'api', 'data', 'dictionaries', 'raw');
const DEFAULT_OUT_FILE = path.join(ROOT_DIR, 'apps', 'api', 'data', 'dictionaries', 'academic-ru-index.tsv');

const SOURCES = [
  { id: 'kuznetsov', file: 'kuznetsov.txt', bit: 1, label: 'Кузнецов' },
  { id: 'ozhegov', file: 'ozhegov.txt', bit: 2, label: 'Ожегов' },
  { id: 'ran', file: 'ran.txt', bit: 4, label: 'РАН' },
];

const STRESS_MARKS_RE = /[\u0300\u0301]/g;
const INVISIBLE_CHARS_RE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const CYRILLIC_INDEX_KEY_RE = /^[а-я]+(?:-[а-я]+)*$/u;

function parseArgs(argv) {
  let rawDir = DEFAULT_RAW_DIR;
  let outFile = DEFAULT_OUT_FILE;
  let mode = 'auto';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--raw' && argv[i + 1]) {
      rawDir = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === '--out' && argv[i + 1]) {
      outFile = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === '--mode' && argv[i + 1]) {
      const nextMode = argv[++i];
      if (nextMode === 'fixture' || nextMode === 'full' || nextMode === 'auto') {
        mode = nextMode;
      } else {
        throw new Error(`Неизвестный режим --mode: ${nextMode}`);
      }
    }
  }

  return { rawDir, outFile, mode };
}

function normalizeIndexKey(raw) {
  return raw
    .normalize('NFKC')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(STRESS_MARKS_RE, '')
    .trim()
    .toLocaleLowerCase('ru-RU')
    .replaceAll('ё', 'е');
}

export function buildAcademicIndex({ rawDir = DEFAULT_RAW_DIR, outFile = DEFAULT_OUT_FILE, mode = 'auto' } = {}) {
  const index = new Map();
  let foundFiles = 0;
  let sawFixtureMarker = false;
  const stats = {};
  const loadedDictionaries = [];

  for (const source of SOURCES) {
    const filePath = path.join(rawDir, source.file);
    if (!existsSync(filePath)) {
      console.warn(`[dict:build] Пропущен отсутствующий файл: ${filePath}`);
      stats[source.file] = 0;
      continue;
    }

    foundFiles += 1;
    const rawText = readFileSync(filePath, 'utf8');
    let count = 0;

    for (const line of rawText.split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith('#')) {
        if (/fixture/i.test(trimmed)) {
          sawFixtureMarker = true;
        }
        continue;
      }

      const key = normalizeIndexKey(trimmed);
      if (!key || !CYRILLIC_INDEX_KEY_RE.test(key)) {
        continue;
      }

      const prevMask = index.get(key) ?? 0;
      index.set(key, prevMask | source.bit);
      count += 1;
    }

    stats[source.file] = count;
    if (count > 0) {
      loadedDictionaries.push(source.id);
    }
  }

  if (foundFiles === 0) {
    throw new Error(`Не найдено ни одного словарного файла в ${rawDir} (ожидались kuznetsov.txt, ozhegov.txt, ran.txt)`);
  }

  const resolvedMode = mode === 'auto'
    ? (sawFixtureMarker || index.size < 5000 ? 'fixture' : 'full')
    : mode;

  const sortedEntries = [...index.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ru'));
  const lines = [
    '# format: lemma\\tmask (1=kuznetsov,2=ozhegov,4=ran)',
    `# mode: ${resolvedMode}`,
    `# loaded: ${loadedDictionaries.join(',')}`,
    `# count: ${sortedEntries.length}`,
    ...sortedEntries.map(([lemma, mask]) => `${lemma}\t${mask}`),
  ];

  mkdirSync(path.dirname(outFile), { recursive: true });
  writeFileSync(outFile, `${lines.join('\n')}\n`, 'utf8');

  return {
    outFile,
    mode: resolvedMode,
    loadedDictionaries,
    totalUniqueLemmas: sortedEntries.length,
    stats,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  const result = buildAcademicIndex(options);
  console.log(
    `[dict:build] Индекс собран: ${result.outFile} (режим: ${result.mode}, словари: [${result.loadedDictionaries.join(', ')}], уникальных лемм: ${result.totalUniqueLemmas})`,
  );
  console.log('[dict:build] Загружено строк по файлам:', result.stats);
}
