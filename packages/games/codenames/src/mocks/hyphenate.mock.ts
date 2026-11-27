import { hyphenateSync as hyphenateEnglish } from 'hyphen/en-us';
import { hyphenateSync as hyphenateRussian } from 'hyphen/ru';

import type { HyphenatedText } from '../core/types';

const SOFT_HYPHEN = '\u00AD';
const MIN_WORD_LENGTH = 6;
const MIN_EDGE_CHARS = 3;
const WORD_PATTERN = /[а-яёА-ЯЁ]+|[a-zA-Z]+/g;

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

function hyphenateWord(word: string): string {
  if (Array.from(word).length < MIN_WORD_LENGTH) {
    return word;
  }

  const hyphenate = /[а-яё]/i.test(word) ? hyphenateRussian : hyphenateEnglish;
  return filterShortEdges(hyphenate(word, {
    hyphenChar: SOFT_HYPHEN,
    minWordLength: MIN_WORD_LENGTH,
  }));
}

export function hyphenateText(raw: string): HyphenatedText {
  const clean = sanitizeWord(raw);
  return {
    raw: clean,
    formatted: clean.replace(WORD_PATTERN, hyphenateWord),
  };
}
