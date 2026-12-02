import { hyphenateText } from './hyphenate';
import type { HyphenatedText } from './types';
import { DEFAULT_WORD_PACK } from './word-packs';

/** Совместимый view нового базового пака: старый словарь Codenames удалён. */
export const DEFAULT_WORDS: readonly HyphenatedText[] = DEFAULT_WORD_PACK.words.map((word) => (
  hyphenateText(word.raw)
));
