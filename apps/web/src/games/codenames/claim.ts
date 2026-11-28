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
  /** После открытия карты её цвет становится публичным. */
  revealed?: boolean;
}

/**
 * Цвет чипса клейма. Скрытые роли не утекают: без роли карта всегда белая.
 */
export function resolveClaimChipTone(input: ClaimChipToneInput): ClaimChipTone {
  if (!input.sameMatch || !input.cardExists) {
    return 'archived';
  }
  if (input.revealed && input.cardRole) {
    return input.cardRole;
  }
  if (!input.isCaptain) {
    return 'white';
  }
  return input.cardRole ?? 'white';
}

export interface ClaimSubmitWindow {
  phase?: string | undefined;
  activeTeam?: string | undefined;
  viewerTeam?: string | null | undefined;
  hasSentClaim: boolean;
  editing: boolean;
}

/** Новый клейм — только пока капитан своей команды ещё не дал шифр. */
export function canSubmitClaim(input: ClaimSubmitWindow): boolean {
  if (input.editing) {
    return true;
  }
  return Boolean(
    input.viewerTeam
    && input.phase === 'clue'
    && input.activeTeam === input.viewerTeam
    && !input.hasSentClaim,
  );
}

export function claimSubmitHint(input: ClaimSubmitWindow): string | null {
  if (input.editing) {
    return null;
  }
  if (input.hasSentClaim) {
    return 'Клейм уже отправлен — нажмите на него, чтобы изменить';
  }
  if (!input.viewerTeam || input.phase !== 'clue' || input.activeTeam !== input.viewerTeam) {
    return 'Отправить можно, пока капитан вашей команды не дал подсказку';
  }
  return null;
}
