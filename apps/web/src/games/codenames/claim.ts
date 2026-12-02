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
    return 'Отправка доступна, пока капитан не дал подсказку';
  }
  return null;
}

export interface EditClaimWindow {
  isSelf: boolean;
  sameMatch: boolean;
  sameTurn: boolean;
  isOperative: boolean;
  phase?: string | undefined;
  activeTeam?: string | undefined;
  viewerTeam?: string | null | undefined;
}

/** Карандаш виден только пока капитан своей команды ещё не дал шифр. */
export function canEditClaimWindow(input: EditClaimWindow): boolean {
  return Boolean(
    input.isSelf
    && input.sameMatch
    && input.sameTurn
    && input.isOperative
    && input.phase === 'clue'
    && input.activeTeam === input.viewerTeam
    && input.viewerTeam != null,
  );
}

/** Единый источник истины удаления карты из клейма (крестик, клик по доске, Backspace). */
export function withoutClaimTokenId(selectedIds: readonly string[], tokenId: string): string[] {
  return selectedIds.filter((id) => id !== tokenId);
}
