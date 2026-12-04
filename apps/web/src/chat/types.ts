/**
 * Типы переиспользуемого чата.
 *
 * Модуль не зависит от конкретной игры: любая игра передаёт сообщения,
 * участников и (опционально) slash-команды через эти структуры.
 */

import type { ChatMentionsDTO, DiceSides } from '@tabletop/shared';

export type ChatTeam = 'red' | 'blue' | 'spectator';

interface BaseChatMessage {
  id: string;
  seq: number;
  ts: number;
  senderId: string | null;
  senderName: string;
  teamAtSend: ChatTeam;
}

export interface ChatTextMessage extends BaseChatMessage {
  kind: 'text';
  text: string;
  mentions?: ChatMentionsDTO | undefined;
}

export interface ChatSystemMessage extends BaseChatMessage {
  kind: 'system';
  code: 'CHAT_CLEARED_BY_HOST';
  params?: Record<string, string> | undefined;
}

export interface ChatDiceRollMessage extends BaseChatMessage {
  kind: 'dice_roll';
  payload: {
    sides: DiceSides;
    results: number[];
    total: number;
  };
}

export interface ChatCoinFlipMessage extends BaseChatMessage {
  kind: 'coin_flip';
  payload: {
    result: 'heads' | 'tails';
  };
}

export interface ChatClaimItem {
  cardId: string;
  word: string;
}

export interface ChatClaimMessage extends BaseChatMessage {
  kind: 'claim';
  gameId: 'cluekeys';
  matchId: string;
  /** Ход, на который загадан клейм; после него клейм сворачивается. */
  turn: number;
  items: ChatClaimItem[];
}

export type ChatMessage =
  | ChatTextMessage
  | ChatSystemMessage
  | ChatClaimMessage
  | ChatDiceRollMessage
  | ChatCoinFlipMessage;

export interface ChatEphemeralMessage {
  id: string;
  ts: number;
  text: string;
  tone?: 'info' | 'error';
  lines?: ChatEphemeralLine[];
}

export interface ChatEphemeralLine {
  command: string;
  aliases?: string;
  description: string;
  note?: string;
}

export interface ChatMember {
  id: string;
  name: string;
  team?: ChatTeam;
  connected?: boolean;
  supporter?: boolean;
}

/** Подсказка для режима ordered-tokens (например, слова доски для /claim). */
export interface SlashTokenSuggestion {
  id: string;
  label: string;
  /** Нормализованная строка: lowerCase, ё → е. */
  searchText: string;
}

export interface ChatSlashExecuteContext {
  tokenIds: string[];
  /** Аргументы для команд с argMode === 'args' (например, /roll 20 3). */
  argsText?: string;
  /** Заполнен при редактировании уже отправленного клейма. */
  messageId?: string;
}

export interface ChatSlashCommand {
  name: string;
  aliases?: readonly string[];
  usage?: string;
  description: string;
  priority: number;
  argMode: 'none' | 'ordered-tokens' | 'args';
  /** Кликабельные пресеты аргументов для argMode === 'args'. */
  argPresets?: readonly string[];
  maxTokens?: number;
  isAvailable: () => boolean;
  getSuggestions?: (query: string, selectedIds: readonly string[]) => SlashTokenSuggestion[];
  onExecute: (ctx: ChatSlashExecuteContext) => void | Promise<void>;
  /** Можно ли сейчас отправить собранные токены. */
  canSubmit?: (ctx: ChatSlashExecuteContext) => boolean;
  /** Подсказка, почему отправка недоступна. */
  submitHint?: string | ((ctx: ChatSlashExecuteContext) => string | null);
}

/** Мост для кликов по игровому полю во время сборки /claim. */
export interface ChatPickBridge {
  activeCommand: string | null;
  selectedIds: string[];
  toggleId: (id: string) => void;
  removeIds: (ids: readonly string[]) => void;
  clearDraft: () => void;
}

export type ClaimChipTone = 'white' | 'red' | 'blue' | 'neutral' | 'assassin' | 'archived';

export interface ChatClaimWave {
  messageId: string;
  cardIds: string[];
  /** Индекс последнего зажжённого чипса; -1 — волна не активна. */
  activeStep: number;
}

export interface ClaimContentProps {
  message: ChatClaimMessage;
  /** Текущий ход матча: старые клеймы автоматически сворачиваются. */
  currentTurn: number;
  /** Свернут ли клейм в точки (управляется шапкой сообщения). */
  expanded: boolean;
  wave: ChatClaimWave | null;
  getTone: (item: ChatClaimItem, index: number) => ClaimChipTone;
  getRevealed: (item: ChatClaimItem, index: number) => boolean;
  onHoverCard?: ((cardId: string | null) => void) | undefined;
}

export type ClaimContentComponent = import('react').ComponentType<ClaimContentProps>;

/** Запрос на редактирование своего отправленного клейма. */
export interface ClaimEditRequest {
  messageId: string;
  items: ChatClaimItem[];
  nonce: number;
}
