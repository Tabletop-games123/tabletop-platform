import type { ClaimChipTone } from '../../chat/types';

export interface ClaimChipToneInput {
  /** Клейм относится к текущему матчу (иначе архив). */
  sameMatch: boolean;
  /** Карта ещё есть в текущей проекции доски. */
  cardExists: boolean;
  /** Смотрит капитан. */
  isCaptain: boolean;
  /** Роль карты доступна только в проекции капитана. */
  cardRole?: 'red' | 'blue' | 'neutral' | 'assassin' | null;
}

/**
 * Цвет чипса клейма. Скрытые роли не утекают: без роли карта всегда белая.
 */
export function resolveClaimChipTone(input: ClaimChipToneInput): ClaimChipTone {
  if (!input.sameMatch || !input.cardExists) {
    return 'archived';
  }
  if (!input.isCaptain) {
    return 'white';
  }
  return input.cardRole ?? 'white';
}
