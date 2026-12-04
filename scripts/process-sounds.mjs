#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_RAW_DIR = path.join(ROOT_DIR, 'raw-sounds');
const DEFAULT_OUT_DIR = path.join(ROOT_DIR, 'apps', 'web', 'public', 'sounds');
const DEFAULT_MANIFEST_PATH = path.join(ROOT_DIR, 'apps', 'web', 'src', 'audio', 'resolved-sources.json');

const SUPPORTED_EXTENSIONS = new Set(['.wav', '.mp3', '.ogg', '.flac', '.m4a', '.aac']);

function parseArgs(argv) {
  let rawDir = DEFAULT_RAW_DIR;
  let outDir = DEFAULT_OUT_DIR;
  let manifestPath = DEFAULT_MANIFEST_PATH;
  let dryRun = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--raw' && argv[i + 1]) {
      rawDir = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === '--out' && argv[i + 1]) {
      outDir = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === '--manifest' && argv[i + 1]) {
      manifestPath = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === '--dry-run') {
      dryRun = true;
    }
  }

  return { rawDir, outDir, manifestPath, dryRun };
}

function buildFilterChain(soundId) {
  const isCardPick = soundId === 'card_pick';
  const filters = [];

  if (soundId === 'timer_urgent_tick') {
    filters.push('atrim=0:0.15', 'asetpts=PTS-STARTPTS');
  }

  filters.push(
    'highpass=f=100',
    isCardPick ? 'afftdn=nr=26:nf=-22:tn=1' : 'afftdn=nr=18:nf=-24:tn=1',
    'silenceremove=start_periods=1:start_duration=0:start_threshold=-52dB',
  );

  if (soundId === 'game_reshuffled') {
    filters.push('atrim=0:0.55', 'asetpts=PTS-STARTPTS');
  }

  filters.push(
    'loudnorm=I=-20:TP=-2.0:LRA=11',
    'areverse',
    'silenceremove=start_periods=1:start_duration=0:start_threshold=-52dB',
    'areverse',
    'afade=t=in:st=0:d=0.012',
    'areverse',
    'afade=t=in:st=0:d=0.015',
    'areverse',
  );

  return filters.join(',');
}

export function processSounds({
  rawDir = DEFAULT_RAW_DIR,
  outDir = DEFAULT_OUT_DIR,
  manifestPath = DEFAULT_MANIFEST_PATH,
  dryRun = false,
} = {}) {
  mkdirSync(rawDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });

  const manifest = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, 'utf8'))
    : {};
  const knownIds = new Set(Object.keys(manifest));

  const files = readdirSync(rawDir, { withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => ({
      name: entry.name,
      id: path.parse(entry.name).name,
      ext: path.extname(entry.name).toLowerCase(),
      fullPath: path.join(rawDir, entry.name),
    }))
    .filter((item) => SUPPORTED_EXTENSIONS.has(item.ext));

  if (files.length === 0) {
    console.log(`[sounds:process] В папке ${rawDir} нет аудиофайлов (${[...SUPPORTED_EXTENSIONS].join(', ')}).`);
    console.log('[sounds:process] Смотри список нужных имён файлов в docs/audio/README.md.');
    return { processed: [], skipped: [] };
  }

  const processed = [];
  const skipped = [];

  for (const file of files) {
    if (knownIds.size > 0 && !knownIds.has(file.id)) {
      console.warn(`[sounds:process] Пропущен неизвестный ID "${file.name}" (нет в resolved-sources.json).`);
      skipped.push(file.name);
      continue;
    }

    const outFile = path.join(outDir, `${file.id}.mp3`);
    const filterChain = buildFilterChain(file.id);
    const args = [
      '-y',
      '-i', file.fullPath,
      '-af', filterChain,
      '-ac', '1',
      '-ar', '44100',
      '-b:a', '128k',
      '-map_metadata', '-1',
      outFile,
    ];

    if (dryRun) {
      console.log(`[sounds:process] [dry-run] ${file.name} -> ${path.relative(ROOT_DIR, outFile)}`);
    } else {
      execFileSync('ffmpeg', args, { stdio: 'pipe' });
      manifest[file.id] = `/sounds/${file.id}.mp3`;
      console.log(`[sounds:process] Готово: ${file.name} -> apps/web/public/sounds/${file.id}.mp3`);
    }
    processed.push(file.id);
  }

  if (!dryRun && processed.length > 0 && existsSync(manifestPath)) {
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    console.log(`[sounds:process] Обновлён манифест источников: ${path.relative(ROOT_DIR, manifestPath)}`);
  }

  return { processed, skipped };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  processSounds(options);
}
