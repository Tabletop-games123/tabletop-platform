import { ChatMessageSchema, type ChatMessageDTO } from '@tabletop/shared';

interface LegacyChatMessage {
  id?: unknown;
  text?: unknown;
  createdAt?: unknown;
  playerId?: unknown;
  authorName?: unknown;
  team?: unknown;
}

/**
 * Приводит историю чата к новой модели (seq/kind). Старые записи в Redis
 * создавались до появления seq и kind — их нельзя терять при деплое.
 */
function normalizeLegacyGameId(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const message = raw as Record<string, unknown>;
  if (message.kind !== 'claim') return raw;
  if (message.gameId !== 'codenames' && message.gameId !== undefined) return raw;
  return { ...message, gameId: 'cluekeys' };
}

export function normalizeChatHistory(raws: readonly unknown[]): ChatMessageDTO[] {
  const messages: ChatMessageDTO[] = [];
  for (const raw of raws) {
    const parsed = ChatMessageSchema.safeParse(normalizeLegacyGameId(raw));
    if (parsed.success) {
      messages.push(parsed.data);
      continue;
    }
    const legacy = raw as LegacyChatMessage;
    if (typeof legacy.text !== 'string' || typeof legacy.createdAt !== 'number') {
      continue;
    }
    const seq = messages.length + 1;
    messages.push({
      kind: 'text',
      id: typeof legacy.id === 'string' ? legacy.id : `legacy-${seq}`,
      seq,
      ts: legacy.createdAt,
      senderId: typeof legacy.playerId === 'string' ? legacy.playerId : null,
      senderName: typeof legacy.authorName === 'string' ? legacy.authorName : '',
      teamAtSend: legacy.team === 'red' || legacy.team === 'blue' ? legacy.team : 'spectator',
      text: legacy.text.slice(0, 100),
    });
  }
  return messages;
}

export function maxChatSeq(messages: readonly ChatMessageDTO[]): number {
  let max = 0;
  for (const message of messages) {
    if (message.seq > max) {
      max = message.seq;
    }
  }
  return max;
}
