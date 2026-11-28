/**
 * Типы переиспользуемого чата.
 *
 * Модуль не зависит от конкретной игры: любая игра передаёт сообщения,
 * участников и (опционально) slash-команды через эти структуры.
 */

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
}

export interface ChatSystemMessage extends BaseChatMessage {
  kind: 'system';
  code: 'CHAT_CLEARED_BY_HOST';
  params?: Record<string, string> | undefined;
}

export interface ChatClaimItem {
  cardId: string;
  word: string;
}

export interface ChatClaimMessage extends BaseChatMessage {
  kind: 'claim';
  gameId: 'codenames';
  matchId: string;
  items: ChatClaimItem[];
}

export type ChatMessage = ChatTextMessage | ChatSystemMessage | ChatClaimMessage;

export interface ChatMember {
  id: string;
  name: string;
}

/** Подсказка для режима ordered-tokens (например, слова доски для /claim). */
export interface SlashTokenSuggestion {
  id: string;
  label: string;
  /** Нормализованная строка: lowerCase, ё → е. */
  searchText: string;
}

export interface ChatSlashCommand {
  name: string;
  description: string;
  priority: number;
  argMode: 'none' | 'ordered-tokens';
  maxTokens?: number;
  isAvailable: () => boolean;
  getSuggestions?: (query: string, selectedIds: readonly string[]) => SlashTokenSuggestion[];
  onExecute: (ctx: { tokenIds: string[] }) => void | Promise<void>;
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
