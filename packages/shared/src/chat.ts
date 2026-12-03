import { z } from 'zod';

/** Команда отправителя на момент отправки (снапшот, не текущая роль). */
export const ChatTeamSnapshotSchema = z.enum(['red', 'blue', 'spectator']);
export type ChatTeamSnapshot = z.infer<typeof ChatTeamSnapshotSchema>;

const BaseChatMessageSchema = z.object({
  id: z.string().min(1),
  /** Монотонный номер сообщения в комнате — база для локального /clear. */
  seq: z.number().int().nonnegative(),
  ts: z.number().int().positive(),
  senderId: z.string().nullable(),
  senderName: z.string(),
  teamAtSend: ChatTeamSnapshotSchema,
});

export const ChatMentionsSchema = z.object({
  userIds: z.array(z.string().min(1)).max(5),
  everyone: z.boolean(),
  teamId: z.enum(['red', 'blue']).nullable(),
});
export type ChatMentionsDTO = z.infer<typeof ChatMentionsSchema>;

export const TextChatMessageSchema = BaseChatMessageSchema.extend({
  kind: z.literal('text'),
  text: z.string().min(1).max(100),
  mentions: ChatMentionsSchema.optional(),
});

export const DiceSidesSchema = z.union([
  z.literal(4),
  z.literal(6),
  z.literal(8),
  z.literal(10),
  z.literal(12),
  z.literal(20),
]);
export type DiceSides = z.infer<typeof DiceSidesSchema>;

export const DiceRollChatMessageSchema = BaseChatMessageSchema.extend({
  kind: z.literal('dice_roll'),
  payload: z.object({
    sides: DiceSidesSchema,
    results: z.array(z.number().int().min(1).max(20)).min(1).max(3),
    total: z.number().int().min(1).max(60),
  }),
});

export const CoinFlipChatMessageSchema = BaseChatMessageSchema.extend({
  kind: z.literal('coin_flip'),
  payload: z.object({
    result: z.enum(['heads', 'tails']),
  }),
});

export const SystemChatMessageSchema = BaseChatMessageSchema.extend({
  kind: z.literal('system'),
  code: z.enum(['CHAT_CLEARED_BY_HOST']),
  params: z.record(z.string(), z.string()).optional(),
});

export const ChatClaimItemSchema = z.object({
  cardId: z.string().min(1),
  /** Снапшот текста на момент отправки: нужен для архивных клеймов. */
  word: z.string().min(1).max(40),
});

export const ClaimChatMessageSchema = BaseChatMessageSchema.extend({
  kind: z.literal('claim'),
  gameId: z.literal('cluekeys'),
  matchId: z.string().min(1),
  /** Ход, на который загадан клейм: после его окончания клейм сворачивается. */
  turn: z.number().int().nonnegative(),
  items: z.array(ChatClaimItemSchema).min(1).max(10),
});

export const ChatMessageSchema = z.discriminatedUnion('kind', [
  TextChatMessageSchema,
  SystemChatMessageSchema,
  ClaimChatMessageSchema,
  DiceRollChatMessageSchema,
  CoinFlipChatMessageSchema,
]);

export type TextChatMessageDTO = z.infer<typeof TextChatMessageSchema>;
export type SystemChatMessageDTO = z.infer<typeof SystemChatMessageSchema>;
export type ClaimChatMessageDTO = z.infer<typeof ClaimChatMessageSchema>;
export type DiceRollChatMessageDTO = z.infer<typeof DiceRollChatMessageSchema>;
export type CoinFlipChatMessageDTO = z.infer<typeof CoinFlipChatMessageSchema>;
export type ChatMessageDTO = z.infer<typeof ChatMessageSchema>;

export const ChatRollPayloadSchema = z.strictObject({
  sides: DiceSidesSchema.default(6),
  count: z.number().int().min(1).max(3).default(1),
});
export type ChatRollPayload = z.infer<typeof ChatRollPayloadSchema>;

export const ChatSendClaimPayloadSchema = z.strictObject({
  commandId: z.string().min(1),
  matchId: z.string().min(1),
  cardIds: z.array(z.string().min(1)).min(1).max(10),
  /** Если передан — редактируем существующий клейм вместо создания нового. */
  messageId: z.string().min(1).optional(),
});
export type ChatSendClaimPayload = z.infer<typeof ChatSendClaimPayloadSchema>;

export const ChatFullClearPayloadSchema = z.strictObject({
  commandId: z.string().min(1),
});
export type ChatFullClearPayload = z.infer<typeof ChatFullClearPayloadSchema>;

export const ChatClearedEventSchema = z.strictObject({
  clearedBeforeSeq: z.number().int().nonnegative(),
  systemMessage: SystemChatMessageSchema,
});
export type ChatClearedEvent = z.infer<typeof ChatClearedEventSchema>;

export const ChatClaimsRemovedEventSchema = z.strictObject({
  ids: z.array(z.string().min(1)).max(500),
});
export type ChatClaimsRemovedEvent = z.infer<typeof ChatClaimsRemovedEventSchema>;
