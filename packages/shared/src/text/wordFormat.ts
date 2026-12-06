import { hyphenateSync as hyphenateEnglish } from 'hyphen/en-us';
import { hyphenateSync as hyphenateRussian } from 'hyphen/ru';

export interface HyphenatedText {
  raw: string;
  formatted: string;
}

const SOFT_HYPHEN = '\u00AD';
const MIN_WORD_LENGTH = 6;
const MIN_COMPOUND_WORD_LENGTH = 11;
const MIN_EDGE_CHARS = 3;
const WORD_PATTERN = /[а-яёА-ЯЁ]+|[a-zA-Z]+/g;
const COMBINING_STRESS = /[\u0300\u0301]/;

export function sanitizeWord(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

function filterShortEdges(word: string): string {
  return word.replaceAll(SOFT_HYPHEN, (match, offset: number) => {
    const leftLength = word.slice(0, offset).replaceAll(SOFT_HYPHEN, '').length;
    const rightLength = word.slice(offset + match.length).replaceAll(SOFT_HYPHEN, '').length;
    return leftLength < MIN_EDGE_CHARS || rightLength < MIN_EDGE_CHARS ? '' : match;
  });
}

function hyphenateWord(word: string, minWordLength: number): string {
  if (Array.from(word).length < minWordLength) {
    return word;
  }

  const hyphenate = /[а-яё]/i.test(word) ? hyphenateRussian : hyphenateEnglish;
  return filterShortEdges(hyphenate(word, {
    hyphenChar: SOFT_HYPHEN,
    minWordLength,
  }));
}

export function hyphenateText(raw: string): HyphenatedText {
  const clean = sanitizeWord(raw);
  if (COMBINING_STRESS.test(clean)) {
    return { raw: clean, formatted: clean };
  }
  const minWordLength = /[\s-]/.test(clean) ? MIN_COMPOUND_WORD_LENGTH : MIN_WORD_LENGTH;
  return {
    raw: clean,
    formatted: clean.replace(WORD_PATTERN, (word) => hyphenateWord(word, minWordLength)),
  };
}
