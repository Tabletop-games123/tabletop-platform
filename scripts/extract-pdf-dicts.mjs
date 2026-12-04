#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_INPUT_DIR = path.resolve(ROOT_DIR, '..', 'raw-dicts');
const DEFAULT_OUT_DIR = path.join(ROOT_DIR, 'apps', 'api', 'data', 'dictionaries', 'raw');

const STRESS_MARKS_RE = /[\u0300\u0301\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu;
const CYRILLIC_WORD_RE = /^[а-яё]+(?:-[а-яё]+)*$/u;

const LATIN_TO_CYRILLIC = new Map([
  ['A', 'А'], ['B', 'В'], ['C', 'С'], ['E', 'Е'], ['H', 'Н'], ['K', 'К'],
  ['M', 'М'], ['O', 'О'], ['P', 'Р'], ['T', 'Т'], ['X', 'Х'],
  ['a', 'а'], ['c', 'с'], ['e', 'е'], ['o', 'о'], ['p', 'р'], ['x', 'х'],
]);

const OCR_SINGLE_SUBS = [
  ['т', 'г'],
  ['т', 'р'],
  ['г', 'т'],
  ['р', 'т'],
  ['ь', 'ы'],
  ['ъ', 'ь'],
  ['ь', 'ъ'],
  ['щ', 'ш'],
  ['ш', 'щ'],
  ['ш', 'н'],
  ['п', 'ц'],
  ['к', 'х'],
  ['х', 'с'],
  ['и', 'й'],
  ['н', 'и'],
  ['и', 'н'],
];

const SAFE_COMPOUND_SUFFIXES = /(?:летний|часовой|дневный|месячный|литровый|метровый|балльный|копеечный|этажный|местный|градусный|рублевый|рублёвый)$/u;
const BROKEN_HYPHEN_SUFFIX_RE = /^([а-яё\-]+)-(ский|цкий|кий|ной|ный|вая|вый|чик)$/u;
const IMPOSSIBLE_OCR_RE = /(?:^ъ|ъ$|[аеёиоуыэюя]ъ(?![еёюя])|пг|щг|гц|гзм|кгр|ввд|чию|ньр|гк|иии|ааа|ооо|еее|ввв|бьк|бкг)/u;
const SINGLE_LETTER_ALLOWED = new Set(['а', 'б', 'в', 'ж', 'и', 'к', 'о', 'с', 'у', 'я']);

const PYTHON_PDF_EXTRACTOR = String.raw`
import json
import os
import re
import sys
import pymupdf

STRESS_RE = re.compile(r'[\u0300\u0301\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]')
LAT2CYR = str.maketrans({
    'A': 'А', 'B': 'В', 'C': 'С', 'E': 'Е', 'H': 'Н', 'K': 'К',
    'M': 'М', 'O': 'О', 'P': 'Р', 'T': 'Т', 'X': 'Х',
    'a': 'а', 'c': 'с', 'e': 'е', 'o': 'о', 'p': 'р', 'x': 'х',
})
RAN_SKIP_PAGES = 8  # Pages 1..8 are preface, abbreviations, and alphabet table

def normalize_oz_head_raw(token: str) -> str:
    w = STRESS_RE.sub('', token).strip()
    w = w.replace('"', '').replace("'", '')
    w = w.replace('III', 'Ш').replace('II', 'П').replace('JI', 'Л')
    w = w.replace('bI', 'Ы').replace('ЫI', 'Ы').replace('b', 'Ь')
    w = w.translate(LAT2CYR)
    w = re.sub(r'[¹²³⁴«»]+$', '', w)
    return w.lower()

def extract_ran(pdf_path: str):
    doc = pymupdf.open(pdf_path)
    items = []
    paren_items = []
    for p in range(RAN_SKIP_PAGES, len(doc)):
        lines = []
        for b in doc[p].get_text('dict').get('blocks', []):
            for l in b.get('lines', []):
                lines.append(l)
        i = 0
        while i < len(lines):
            spans = lines[i].get('spans', [])
            j = 0
            while j < len(spans):
                s = spans[j]
                if 'Bold' in s.get('font', '') and s.get('size', 0) >= 9.5:
                    parts = [s.get('text', '')]
                    k = j + 1
                    while k < len(spans):
                        ns = spans[k]
                        if 'Bold' in ns.get('font', ''):
                            parts.append(ns.get('text', ''))
                            k += 1
                        elif not ns.get('text', '').strip():
                            k += 1
                        else:
                            break
                    txt = ''.join(parts).strip()
                    if txt.endswith('-') and k >= len(spans) and i + 1 < len(lines):
                        nxt_spans = lines[i + 1].get('spans', [])
                        if nxt_spans and 'Bold' in nxt_spans[0].get('font', '') and nxt_spans[0].get('size', 0) >= 9.5:
                            txt = txt + nxt_spans[0].get('text', '').strip()
                            i += 1
                            k = len(spans)
                    j = k
                    clean = STRESS_RE.sub('', txt).strip(' ,.;:!?«»"')
                    if not clean or '...' in clean or '…' in clean or clean.startswith('-') or clean.endswith('-'):
                        continue
                    if ' ' in clean:
                        continue
                    items.append(clean)
                else:
                    j += 1
            i += 1
    doc.close()
    return {'mode': 'ran', 'entries': items}

def extract_ozhegov(pdf_path: str):
    doc = pymupdf.open(pdf_path)
    heads = []
    nests = []
    # Pages 1..2 are empty/annotation; articles begin on page 3 (index 2)
    for p in range(2, len(doc)):
        lines = []
        for b in doc[p].get_text('dict').get('blocks', []):
            for l in b.get('lines', []):
                txt = ''.join(s.get('text', '') for s in l.get('spans', [])).strip()
                if txt:
                    lines.append((l['bbox'][0], txt))
        i = 0
        while i < len(lines):
            x0, txt = lines[i]
            if p == 2 and txt in ('Ожегов С И Шведова Н Ю', 'С.И.Ожегов, Н.Ю.Шведова', 'Толковый словарь русского языка', 'A'):
                i += 1
                continue

            merged = txt
            if re.match(r'^[А-ЯЁA-Z][А-ЯЁA-ZbI"\'\-]{2,}-$', txt) and i + 1 < len(lines):
                nxt_txt = lines[i + 1][1]
                if re.match(r'^[А-ЯЁA-Z]', nxt_txt):
                    merged = txt + nxt_txt
                    i += 1

            # Fix OCR split headword at start of entry before comma: e.g. "БЕЛЬЕВЩИ ЦА, -ы" -> "БЕЛЬЕВЩИЦА, -ы"
            merged = re.sub(
                r'^(\d+\s+)?([А-ЯЁA-Z]{5,})\s+([А-ЯЁA-Z]{2,3})(?=\s*[,;\[])',
                lambda m: f"{m.group(1) or ''}{m.group(2)}{m.group(3)}"
                if m.group(3) not in ('НЕ', 'НО', 'ИХ', 'ЕЁ', 'ОН', 'ДА', 'ТО', 'НА', 'ПО', 'ЗА')
                else m.group(0),
                merged,
            )

            candidates = []
            if x0 >= 95:
                m = re.match(r'^(?:\d+\s+)?([А-ЯЁA-Z][А-ЯЁA-ZbI0-9"\'\-]{0,39})(.*)$', merged)
                if m:
                    candidates.append((m.group(1), m.group(2)))
            else:
                m = re.match(
                    r'^([А-ЯЁA-Z][А-ЯЁA-ZbI0-9"\'\-]{2,39})([\d¹²³⁴]*\s*(?:,|;|\[|\b(?:см\.|нареч\.|предлог|союз|частица|межд\.|нескл\.|мн\.|сов\.|несов\.|вводн\.|прил\.|мест\.|числ\.)))(.*)$',
                    merged,
                )
                if m:
                    candidates.append((m.group(1), m.group(2) + m.group(3)))

            # Also handle secondary headword on the same line: e.g. "ВСЁ-ТАКИ и (разг.) ВСЁ Ж ТАКИ" or "ДОМОУПРАВ, -а и ДОМУПРАВ, -а" or "... см. X. СЛОВО2, -а"
            for m2 in re.finditer(r'(?:^|\.\s+|\sи\s(?:\([^)]{1,20}\)\s+)?)([А-ЯЁA-Z][А-ЯЁA-ZbI0-9"\'\-]{2,39})(?=\s*(?:,|;|\[|\bсм\.))', merged):
                candidates.append((m2.group(1), merged[m2.end():]))

            for cand_raw, rest in candidates:
                rest_l = rest.lstrip()
                if rest_l.startswith('...') or rest_l.startswith('…'):
                    continue
                lower_rest = rest_l[:90].lower()
                if 'первая часть' in lower_rest or 'конечная часть' in lower_rest:
                    continue
                if rest and not re.match(r'^[\s,;.\[\(\d¹²³⁴"«»]', rest):
                    continue
                if cand_raw.endswith('-'):
                    continue
                heads.append(normalize_oz_head_raw(cand_raw))

            for mn in re.finditer(
                r'(?:II|11|\|\||[ИОНЯ])\s+(?:прил\.|сущ\.|ж\.|м\.|ср\.|сов\.|несов\.|уменьш\.|ласк\.|многокр\.)\s+([а-яёa-z\-]{3,40})(?=[\s,;.(])',
                txt,
            ):
                nw = STRESS_RE.sub('', mn.group(1)).translate(LAT2CYR).lower()
                if re.match(r'^[а-яё]+(?:-[а-яё]+)*$', nw):
                    nests.append(nw)
            i += 1

        # Also extract nest words that wrap across a line break (e.g. "II прил.\n абажурный" or "аб-\nсентеистский")
        page_text = '\n'.join(t for _, t in lines)
        page_text_dehyphen = re.sub(r'([а-яёa-z]{2,})-\s*\n\s*([а-яёa-z]{2,})', r'\1\2', page_text)
        page_flat = re.sub(r'\s*\n\s*', ' ', page_text_dehyphen)
        for mn in re.finditer(
            r'(?:II|11|\|\||[ИОНЯ])\s+(?:прил\.|сущ\.|ж\.|м\.|ср\.|сов\.|несов\.|уменьш\.|ласк\.|многокр\.)\s+([а-яёa-z\-]{3,40})(?=[\s,;.(])',
            page_flat,
        ):
            nw = STRESS_RE.sub('', mn.group(1)).translate(LAT2CYR).lower()
            if re.match(r'^[а-яё]+(?:-[а-яё]+)*$', nw):
                nests.append(nw)
    doc.close()
    return {'mode': 'ozhegov', 'heads': heads, 'nests': nests}

def extract_generic_pdf(pdf_path: str):
    doc = pymupdf.open(pdf_path)
    items = []
    for p in range(len(doc)):
        for b in doc[p].get_text('dict').get('blocks', []):
            for l in b.get('lines', []):
                spans = l.get('spans', [])
                if not spans:
                    continue
                first_span = spans[0]
                text_line = ''.join(s.get('text', '') for s in spans).strip()
                if not text_line:
                    continue
                if 'Bold' in first_span.get('font', ''):
                    items.append(first_span.get('text', '').strip())
                else:
                    m = re.match(r'^([А-ЯЁA-Z][А-ЯЁA-Z\-]{1,39})(?=[\s,;.\[\(\d])', text_line)
                    if m:
                        items.append(m.group(1))
    doc.close()
    return {'mode': 'generic', 'entries': items}

def main():
    kind, pdf_path, out_json = sys.argv[1], sys.argv[2], sys.argv[3]
    if kind == 'ran':
        res = extract_ran(pdf_path)
    elif kind == 'ozhegov':
        res = extract_ozhegov(pdf_path)
    else:
        res = extract_generic_pdf(pdf_path)
    with open(out_json, 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False)

if __name__ == '__main__':
    main()
`;

function parseArgs(argv) {
  let inputDir = DEFAULT_INPUT_DIR;
  let outDir = DEFAULT_OUT_DIR;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--in' && argv[i + 1]) {
      inputDir = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === '--out' && argv[i + 1]) {
      outDir = path.resolve(process.cwd(), argv[++i]);
    }
  }

  return { inputDir, outDir };
}

function normalizeLatin(word) {
  let out = '';
  for (const ch of word) {
    out += LATIN_TO_CYRILLIC.get(ch) ?? ch;
  }
  return out;
}

function cleanBasicWord(raw) {
  return normalizeLatin(
    raw
      .normalize('NFKC')
      .replace(STRESS_MARKS_RE, '')
      .trim()
      .replace(/^[,.;:!?«»"'\d]+/u, '')
      .replace(/[,.;:!?«»"'\d]+$/u, ''),
  ).toLocaleLowerCase('ru-RU');
}

function expandParenForms(rawToken) {
  const cleaned = normalizeLatin(rawToken.normalize('NFKC').replace(STRESS_MARKS_RE, '').trim());
  const match = cleaned.match(/^([а-яёa-z\-]+)\(([а-яё\-]+)\)\d*$/iu);
  if (!match) {
    return null;
  }
  const base = match[1].toLocaleLowerCase('ru-RU');
  const suffix = match[2].toLocaleLowerCase('ru-RU');
  if (!CYRILLIC_WORD_RE.test(base)) {
    return [];
  }
  if (suffix === 'ся' || suffix === 'сь' || suffix === 'те' || suffix === 'ли' || suffix === '-то') {
    const combined = `${base}${suffix}`;
    return CYRILLIC_WORD_RE.test(combined) ? [base, combined] : [base];
  }
  return [base];
}

async function initOpenCorpora() {
  const require = createRequire(path.join(ROOT_DIR, 'apps', 'api', 'package.json'));
  const Az = require('az');
  const azDir = path.join(path.dirname(require.resolve('az/package.json')), 'dicts');
  await new Promise((resolve, reject) => {
    Az.Morph.init(azDir, (err) => (err ? reject(err) : resolve()));
  });
  return Az;
}

function runPythonPdfExtract(kind, pdfPath, tmpDir) {
  const pyPath = path.join(tmpDir, 'pdf_extract.py');
  if (!existsSync(pyPath)) {
    writeFileSync(pyPath, PYTHON_PDF_EXTRACTOR, 'utf8');
  }
  const outJson = path.join(tmpDir, `${kind}.json`);
  execFileSync('python', [pyPath, kind, pdfPath, outJson], {
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  return JSON.parse(readFileSync(outJson, 'utf8'));
}

function decodeTextBuffer(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le');
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buf.length - 2);
    for (let i = 2; i + 1 < buf.length; i += 2) {
      swapped[i - 2] = buf[i + 1];
      swapped[i - 1] = buf[i];
    }
    return swapped.toString('utf16le');
  }
  return buf.toString('utf8').replace(/^\uFEFF/u, '');
}

function extractTxtHeadwords(filePath) {
  const text = decodeTextBuffer(readFileSync(filePath));
  const out = new Set();
  for (const line of text.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const expanded = expandParenForms(trimmed);
    if (expanded) {
      for (const w of expanded) out.add(w);
      continue;
    }
    const word = cleanBasicWord(trimmed.split(/[\s,;([]/u)[0] ?? '');
    if (CYRILLIC_WORD_RE.test(word)) {
      out.add(word);
    }
  }
  return [...out].sort((a, b) => a.localeCompare(b, 'ru'));
}

function extractDslHeadwords(filePath) {
  const text = decodeTextBuffer(readFileSync(filePath));
  const out = new Set();
  for (const line of text.split(/\r?\n/u)) {
    if (!line || /^\s/u.test(line) || line.startsWith('#')) continue;
    const stripped = line
      .replace(/\{[^}]*\}/gu, '')
      .replace(/\[[^\]]*\]/gu, '')
      .trim();
    if (!stripped) continue;
    const expanded = expandParenForms(stripped.split(/[,;]/u)[0] ?? '');
    if (expanded) {
      for (const w of expanded) out.add(w);
      continue;
    }
    const first = cleanBasicWord(stripped.split(/[\s,;]/u)[0] ?? '');
    if (CYRILLIC_WORD_RE.test(first)) {
      out.add(first);
    }
  }
  return [...out].sort((a, b) => a.localeCompare(b, 'ru'));
}

function extractMarkupHeadwords(xmlChunks) {
  const out = new Set();
  const boldRe = /<(?:strong|b|emphasis|title|h[1-6])\b[^>]*>([\s\S]*?)<\/(?:strong|b|emphasis|title|h[1-6])>/giu;
  for (const html of xmlChunks) {
    let m;
    while ((m = boldRe.exec(html)) !== null) {
      const text = m[1].replace(/<[^>]+>/gu, ' ').trim();
      if (!text || text.includes('...')) continue;
      const expanded = expandParenForms(text.split(/[,;]/u)[0] ?? '');
      if (expanded) {
        for (const w of expanded) out.add(w);
        continue;
      }
      const token = text.split(/[\s,;([]/u)[0] ?? '';
      const word = cleanBasicWord(token);
      if (CYRILLIC_WORD_RE.test(word) && word.length <= 40) {
        out.add(word);
      }
    }
  }
  return [...out].sort((a, b) => a.localeCompare(b, 'ru'));
}

function extractEpubHtmlChunks(epubPath) {
  const buf = readFileSync(epubPath);
  const chunks = [];
  let offset = 0;
  // Walk ZIP local file headers (PK\x03\x04)
  while (offset + 30 <= buf.length) {
    if (buf.readUInt32LE(offset) !== 0x04034b50) {
      offset += 1;
      continue;
    }
    const compression = buf.readUInt16LE(offset + 8);
    const compSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const entryName = buf.subarray(nameStart, nameStart + nameLen).toString('utf8');
    const compData = buf.subarray(dataStart, dataStart + compSize);
    if (/\.(?:x?html?|xml)$/iu.test(entryName) && compSize > 0) {
      try {
        const raw = compression === 8 ? inflateRawSync(compData) : compression === 0 ? compData : null;
        if (raw) {
          chunks.push(raw.toString('utf8'));
        }
      } catch {
        // Ignore corrupted or unsupported zip entry
      }
    }
    offset = dataStart + Math.max(0, compSize);
  }
  return chunks;
}

function processRanEntries(entries) {
  const out = new Set();
  for (const raw of entries) {
    const expanded = expandParenForms(raw);
    if (expanded) {
      for (const word of expanded) {
        if (CYRILLIC_WORD_RE.test(word)) {
          out.add(word);
        }
      }
      continue;
    }
    const word = cleanBasicWord(raw);
    if (!CYRILLIC_WORD_RE.test(word)) continue;
    // Skip obvious 1-letter non-word noise, keep genuine 1-letter words
    if (word.length === 1 && !SINGLE_LETTER_ALLOWED.has(word)) continue;
    // Fix exact typographic typo present in RAN 2017 source ('массово-юридическиий')
    if (word.endsWith('иий')) {
      const fixed = `${word.slice(0, -3)}ий`;
      if (CYRILLIC_WORD_RE.test(fixed)) {
        out.add(fixed);
        continue;
      }
    }
    out.add(word);
  }
  return [...out].sort((a, b) => a.localeCompare(b, 'ru'));
}

function processOzhegovEntries({ heads, nests }, ranSet, Az) {
  const isKnown = (word) => {
    const key = word.replaceAll('ё', 'е');
    if (ranSet.has(key)) return true;
    return Az ? Az.Morph(word).some((parse) => parse.parser === 'Dictionary') : false;
  };

  const tryOneCharRepair = (word) => {
    for (let i = 0; i < word.length; i += 1) {
      const ch = word[i];
      for (const [from, to] of OCR_SINGLE_SUBS) {
        if (ch !== from) continue;
        const candidate = `${word.slice(0, i)}${to}${word.slice(i + 1)}`;
        if (candidate.endsWith('иий')) continue;
        if (isKnown(candidate)) return candidate;
      }
    }
    // Remove stray OCR 'г'/'т' inserted before consonant clusters (e.g. 'дощгнт', 'галлицигзм')
    for (let i = 1; i < word.length - 1; i += 1) {
      if (word[i] === 'г' || word[i] === 'т') {
        const candidate = `${word.slice(0, i)}${word.slice(i + 1)}`;
        if (isKnown(candidate)) return candidate;
      }
    }
    // Join accidental OCR line-break hyphen one at a time (e.g. 'доберман-пин-чер' -> 'доберман-пинчер')
    if (word.includes('-')) {
      for (let i = 0; i < word.length; i += 1) {
        if (word[i] === '-') {
          const joinedOne = `${word.slice(0, i)}${word.slice(i + 1)}`;
          if (isKnown(joinedOne)) return joinedOne;
        }
      }
      const joinedAll = word.replaceAll('-', '');
      if (isKnown(joinedAll)) return joinedAll;
    }
    return null;
  };

  const out = new Set();

  for (const rawHead of heads) {
    let w = rawHead.replace(/^вь(?![еёиюя])/u, 'вы');

    // Trailing '3' in Ozhegov OCR is almost always Cyrillic 'З' (e.g. 'зара3' -> 'зараз')
    if (/^[а-яё]{2,}3$/u.test(w)) {
      const asZ = `${w.slice(0, -1)}з`;
      if (isKnown(asZ) || !isKnown(w.slice(0, -1))) {
        w = asZ;
      }
    }

    w = w.replace(/\d+$/u, '');
    if (!CYRILLIC_WORD_RE.test(w)) continue;

    if (w === 'см' || (w.length === 1 && !SINGLE_LETTER_ALLOWED.has(w))) {
      continue;
    }

    if (isKnown(w)) {
      out.add(w);
      continue;
    }

    // Never mutate well-formed compound adjectives missing from OpenCorpora ('восьмилетний', 'двухэтажный', etc.)
    if (!SAFE_COMPOUND_SUFFIXES.test(w)) {
      const repaired = tryOneCharRepair(w);
      if (repaired && CYRILLIC_WORD_RE.test(repaired)) {
        out.add(repaired);
        continue;
      }
    }

    // Join broken hyphenation before standard adjective suffixes ('удэхей-ский' -> 'удэхейский', 'бодряц-кий' -> 'бодряцкий')
    const brokenSuffixMatch = w.match(BROKEN_HYPHEN_SUFFIX_RE);
    if (brokenSuffixMatch) {
      w = `${brokenSuffixMatch[1]}${brokenSuffixMatch[2]}`;
    }

    if (w.length <= 2) continue;
    if (IMPOSSIBLE_OCR_RE.test(w)) continue;
    out.add(w);
  }

  // Include Ozhegov nested derivatives ('|| прил. абажурный', '|| ж. абитуриентка') verified against RAN/OpenCorpora
  for (const nestWord of nests) {
    if (CYRILLIC_WORD_RE.test(nestWord) && isKnown(nestWord)) {
      out.add(nestWord);
    }
  }

  return [...out].sort((a, b) => a.localeCompare(b, 'ru'));
}

function findInputFile(inputDir, baseName, extensions) {
  for (const ext of extensions) {
    const candidate = path.join(inputDir, `${baseName}.${ext}`);
    if (existsSync(candidate)) {
      return { filePath: candidate, ext };
    }
  }
  return null;
}

export async function extractRawDictionaries({
  inputDir = DEFAULT_INPUT_DIR,
  outDir = DEFAULT_OUT_DIR,
} = {}) {
  mkdirSync(outDir, { recursive: true });
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'dict-extract-'));

  try {
    let Az = null;
    try {
      Az = await initOpenCorpora();
    } catch (err) {
      console.warn('[dict:extract] OpenCorpora (az) недоступна, OCR-ремонт будет упрощённым:', err instanceof Error ? err.message : err);
    }

    const report = {};
    const ranInput = findInputFile(inputDir, 'ran', ['pdf', 'txt']);
    let ranNormalizedSet = new Set();

    if (ranInput) {
      let ranWords = [];
      if (ranInput.ext === 'pdf') {
        const parsed = runPythonPdfExtract('ran', ranInput.filePath, tmpDir);
        ranWords = processRanEntries(parsed.entries ?? []);
      } else {
        ranWords = extractTxtHeadwords(ranInput.filePath);
      }
      ranNormalizedSet = new Set(ranWords.map((w) => w.replaceAll('ё', 'е')));
      const outPath = path.join(outDir, 'ran.txt');
      writeFileSync(
        outPath,
        `# source: ${path.basename(ranInput.filePath)}\n# count: ${ranWords.length}\n${ranWords.join('\n')}\n`,
        'utf8',
      );
      report.ran = { source: path.basename(ranInput.filePath), count: ranWords.length, outPath };
    }

    const ozInput = findInputFile(inputDir, 'ozhegov', ['pdf', 'txt']);
    if (ozInput) {
      let ozWords = [];
      if (ozInput.ext === 'pdf') {
        const parsed = runPythonPdfExtract('ozhegov', ozInput.filePath, tmpDir);
        ozWords = processOzhegovEntries(parsed, ranNormalizedSet, Az);
      } else {
        ozWords = extractTxtHeadwords(ozInput.filePath);
      }
      const outPath = path.join(outDir, 'ozhegov.txt');
      writeFileSync(
        outPath,
        `# source: ${path.basename(ozInput.filePath)}\n# count: ${ozWords.length}\n${ozWords.join('\n')}\n`,
        'utf8',
      );
      report.ozhegov = { source: path.basename(ozInput.filePath), count: ozWords.length, outPath };
    }

    const kuzInput = findInputFile(inputDir, 'kuznetsov', ['txt', 'dsl', 'fb2', 'epub', 'pdf']);
    const kuzOutPath = path.join(outDir, 'kuznetsov.txt');
    if (kuzInput) {
      let kuzWords = [];
      if (kuzInput.ext === 'txt') {
        kuzWords = extractTxtHeadwords(kuzInput.filePath);
      } else if (kuzInput.ext === 'dsl') {
        kuzWords = extractDslHeadwords(kuzInput.filePath);
      } else if (kuzInput.ext === 'fb2') {
        kuzWords = extractMarkupHeadwords([readFileSync(kuzInput.filePath, 'utf8')]);
      } else if (kuzInput.ext === 'epub') {
        kuzWords = extractMarkupHeadwords(extractEpubHtmlChunks(kuzInput.filePath));
      } else if (kuzInput.ext === 'pdf') {
        const parsed = runPythonPdfExtract('generic', kuzInput.filePath, tmpDir);
        kuzWords = processRanEntries(parsed.entries ?? []);
      }
      writeFileSync(
        kuzOutPath,
        `# source: ${path.basename(kuzInput.filePath)}\n# count: ${kuzWords.length}\n${kuzWords.join('\n')}\n`,
        'utf8',
      );
      report.kuznetsov = { source: path.basename(kuzInput.filePath), count: kuzWords.length, outPath: kuzOutPath };
    } else {
      if (existsSync(kuzOutPath)) {
        unlinkSync(kuzOutPath);
      }
      report.kuznetsov = null;
    }

    return report;
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  const report = await extractRawDictionaries(options);
  console.log('[dict:extract] Готово:', JSON.stringify(report, null, 2));
}
