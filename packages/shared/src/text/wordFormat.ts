const MIN_EDGE_CHARS = 3;
const RU_VOWELS = /[аеёиоуыэюяАЕЁИОУЫЭЮЯ]/;
const NO_BREAK_BEFORE = /[ьъйЬЪЙ]/;

export function sanitizeWord(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * Находит допустимые позиции слогового переноса в русском слове
 * без висячих 1–2 букв по краям (минимум 3 символа с каждой стороны).
 */
export function findRussianSyllableBreaks(word: string): number[] {
  const chars = Array.from(word);
  const len = chars.length;
  if (len < MIN_EDGE_CHARS * 2) return [];

  const isVowel = (idx: number) => RU_VOWELS.test(chars[idx] ?? '');
  const hasVowel = (from: number, to: number) => {
    for (let i = from; i < to; i += 1) {
      if (isVowel(i)) return true;
    }
    return false;
  };

  const breaks: number[] = [];
  for (let i = MIN_EDGE_CHARS; i <= len - MIN_EDGE_CHARS; i += 1) {
    const prev = chars[i - 1] ?? '';
    const curr = chars[i] ?? '';
    if (NO_BREAK_BEFORE.test(curr)) continue;
    if (!hasVowel(0, i) || !hasVowel(i, len)) continue;

    // 1) После гласной перед согласной + гласной (V-CV)
    if (isVowel(i - 1) && !isVowel(i) && i + 1 < len && isVowel(i + 1)) {
      breaks.push(i);
      continue;
    }
    // 2) После ь/ъ/й
    if (NO_BREAK_BEFORE.test(prev)) {
      breaks.push(i);
      continue;
    }
    // 3) Между двумя согласными (VC-CV)
    if (!isVowel(i - 1) && !isVowel(i)) {
      breaks.push(i);
      continue;
    }
    // 4) Между двумя гласными (V-V)
    if (isVowel(i - 1) && isVowel(i)) {
      breaks.push(i);
    }
  }

  return breaks;
}

/**
 * Форматирует сверхдлинное слово (>= minSplitLength букв) или словосочетание
 * в 2 сбалансированные строки с дефисом по правилам русского переноса.
 */
export function formatBalancedRussianWord(raw: string, minSplitLength = 14): string {
  const clean = sanitizeWord(raw);
  if (!clean) return clean;

  // Словосочетания переносим по самому сбалансированному пробелу.
  if (clean.includes(' ')) {
    const spaceIndexes: number[] = [];
    for (let i = 0; i < clean.length; i += 1) {
      if (clean[i] === ' ') spaceIndexes.push(i);
    }
    let bestIdx = spaceIndexes[0]!;
    let bestScore = Infinity;
    for (const idx of spaceIndexes) {
      const top = clean.slice(0, idx).trim();
      const bottom = clean.slice(idx + 1).trim();
      if (!top || !bottom) continue;
      const topLen = Array.from(top).length;
      const bottomLen = Array.from(bottom).length;
      const score = Math.abs(topLen - bottomLen) + (topLen < bottomLen ? 0.5 : 0);
      if (score < bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    }
    const top = clean.slice(0, bestIdx).trim();
    const bottom = clean.slice(bestIdx + 1).trim();
    return top && bottom ? `${top}\n${bottom}` : clean;
  }

  const chars = Array.from(clean);
  if (chars.length < minSplitLength) {
    return clean;
  }

  // Если в слове уже есть дефис с достаточными частями — переносим по нему.
  const dashIdx = chars.indexOf('-');
  if (dashIdx >= MIN_EDGE_CHARS && chars.length - dashIdx - 1 >= MIN_EDGE_CHARS) {
    return `${chars.slice(0, dashIdx + 1).join('')}\n${chars.slice(dashIdx + 1).join('')}`;
  }

  const breaks = findRussianSyllableBreaks(clean);
  if (breaks.length === 0) {
    return clean;
  }

  const mid = chars.length / 2;
  let bestBreak = breaks[0]!;
  let bestDist = Infinity;
  for (const pos of breaks) {
    const dist = Math.abs(pos - mid);
    if (dist < bestDist) {
      bestDist = dist;
      bestBreak = pos;
    }
  }

  return `${chars.slice(0, bestBreak).join('')}-\n${chars.slice(bestBreak).join('')}`;
}
