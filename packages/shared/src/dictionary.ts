import { z } from 'zod';

export type DictionaryId = 'kuznetsov' | 'ozhegov' | 'ran';

export const DICTIONARY_IDS: readonly DictionaryId[] = ['kuznetsov', 'ozhegov', 'ran'];

export interface DictionaryFlags {
  kuznetsov: boolean;
  ozhegov: boolean;
  ran: boolean;
}

export interface DictionaryLemmaMatch {
  lemma: string;
  dictionaries: DictionaryFlags;
  foundCount: number;
  isAllowed: boolean;
}

export interface DictionaryCheckResult {
  input: string;
  normalized: string;
  lemmas: string[];
  dictionaries: DictionaryFlags;
  loadedDictionaries: DictionaryId[];
  isAllowed: boolean;
  foundCount: number;
  lemmaMatches: DictionaryLemmaMatch[];
  indexMode: 'fixture' | 'full';
}

export const DICTIONARY_WORD_MAX_LENGTH = 40;
export const DICTIONARY_WORD_RAW_MAX_LENGTH = 64;

const STRESS_MARKS_RE = /[\u0300\u0301]/g;
const INVISIBLE_CHARS_RE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const CYRILLIC_WORD_RE = /^[а-яё]+(?:-[а-яё]+)*$/u;

export function normalizeDictionaryWord(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(STRESS_MARKS_RE, '')
    .trim()
    .toLocaleLowerCase('ru-RU');
}

export function toDictionaryIndexKey(word: string): string {
  return normalizeDictionaryWord(word).replaceAll('ё', 'е');
}

export function isValidDictionaryWordInput(raw: string): boolean {
  if (raw.length > DICTIONARY_WORD_RAW_MAX_LENGTH) {
    return false;
  }
  const normalized = normalizeDictionaryWord(raw);
  const length = Array.from(normalized).length;
  if (length < 1 || length > DICTIONARY_WORD_MAX_LENGTH) {
    return false;
  }
  return CYRILLIC_WORD_RE.test(normalized);
}

export const DictionaryWordQuerySchema = z.object({
  word: z
    .string({ error: 'Введите слово для проверки' })
    .trim()
    .min(1, 'Введите слово для проверки')
    .max(DICTIONARY_WORD_RAW_MAX_LENGTH, `Слово не должно быть длиннее ${DICTIONARY_WORD_MAX_LENGTH} букв`)
    .refine(isValidDictionaryWordInput, 'Введите одно русское слово (до 40 букв)'),
});
