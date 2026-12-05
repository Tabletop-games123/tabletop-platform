import type {
  ChatClaimMessage,
  ChatCoinFlipMessage,
  ChatDiceRollMessage,
  ChatMessage,
  ChatTextMessage,
} from './types';

export type ChatColorKey = 'self' | 'red' | 'blue' | 'spectator';

export interface ChatGroup {
  key: string;
  senderId: string;
  colorKey: ChatColorKey;
  firstTs: number;
  senderName: string;
  messages: ChatTextMessage[];
}

export type ChatItem =
  | { type: 'text'; group: ChatGroup }
  | { type: 'claim'; message: ChatClaimMessage }
  | { type: 'dice_roll'; message: ChatDiceRollMessage }
  | { type: 'coin_flip'; message: ChatCoinFlipMessage }
  | { type: 'system'; message: ChatMessage & { kind: 'system' } };

/** Сообщения, видимые после локального /clear и с учётом мутов. */
export function filterVisibleMessages(
  messages: readonly ChatMessage[],
  cutoff: number,
  mutedIds: readonly string[],
): ChatMessage[] {
  return messages.filter((message) => (
    message.seq > cutoff
    && (!message.senderId || !mutedIds.includes(message.senderId))
  ));
}

export function colorOf(message: ChatMessage, currentPlayerId: string): ChatColorKey {
  if (message.senderId === currentPlayerId) {
    return 'self';
  }
  return message.teamAtSend === 'red'
    ? 'red'
    : message.teamAtSend === 'blue'
      ? 'blue'
      : 'spectator';
}

/** Максимальное число сообщений подряд и пауза (мс) внутри одной склеенной группы. */
const MAX_GROUP_MESSAGES = 5;
const MAX_GROUP_GAP_MS = 120_000;

/** Склеивает подряд идущие текстовые сообщения одного автора и цвета. */
export function groupChatMessages(messages: readonly ChatMessage[], currentPlayerId: string): ChatItem[] {
  const items: ChatItem[] = [];
  for (const message of messages) {
    if (message.kind === 'claim') {
      items.push({ type: 'claim', message });
      continue;
    }
    if (message.kind === 'system') {
      items.push({ type: 'system', message });
      continue;
    }
    if (message.kind === 'dice_roll') {
      items.push({ type: 'dice_roll', message });
      continue;
    }
    if (message.kind === 'coin_flip') {
      items.push({ type: 'coin_flip', message });
      continue;
    }
    const colorKey = colorOf(message, currentPlayerId);
    const last = items[items.length - 1];
    const lastGroupedMsg = last?.type === 'text' ? last.group.messages[last.group.messages.length - 1] : null;
    if (last?.type === 'text'
      && last.group.senderId === message.senderId
      && last.group.colorKey === colorKey
      && last.group.messages.length < MAX_GROUP_MESSAGES
      && lastGroupedMsg != null
      && message.ts - lastGroupedMsg.ts <= MAX_GROUP_GAP_MS) {
      last.group.messages.push(message);
    } else {
      items.push({
        type: 'text',
        group: {
          key: `${message.senderId ?? 'anon'}:${colorKey}:${message.id}`,
          senderId: message.senderId ?? '',
          senderName: message.senderName,
          colorKey,
          firstTs: message.ts,
          messages: [message],
        },
      });
    }
  }
  return items;
}
