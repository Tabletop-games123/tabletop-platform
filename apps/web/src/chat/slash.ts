import type { SlashTokenSuggestion } from './types';

export function normalizeSlashText(value: string): string {
  return value.toLowerCase().replaceAll('ё', 'е');
}

/** Ранжирование: начало фразы → начало слова (пробел/дефис) → подстрока → -1. */
export function rankSlashMatch(query: string, text: string): number {
  const normalizedQuery = normalizeSlashText(query).trim();
  const normalizedText = normalizeSlashText(text);
  if (!normalizedQuery) {
    return 0;
  }
  if (normalizedText.startsWith(normalizedQuery)) {
    return 0;
  }
  const words = normalizedText.split(/[\s-]+/u);
  if (words.some((word) => word.startsWith(normalizedQuery))) {
    return 1;
  }
  return normalizedText.includes(normalizedQuery) ? 2 : -1;
}

export function sortSlashSuggestions(
  query: string,
  suggestions: readonly SlashTokenSuggestion[],
): SlashTokenSuggestion[] {
  return suggestions
    .map((suggestion) => ({ suggestion, rank: rankSlashMatch(query, suggestion.searchText) }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.suggestion.label.localeCompare(b.suggestion.label, 'ru'))
    .map((entry) => entry.suggestion);
}
