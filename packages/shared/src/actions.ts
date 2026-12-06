import { z } from 'zod';

import {
  BoardLayoutConfigSchema,
  CHAT_MAX_LENGTH,
  GameModeSchema,
  WordPackSlugSchema,
  PlayerColorSchema,
  PlayerRoleSchema,
  RoomPrivacySchema,
  TeamSchema,
  TimerConfigSchema,
} from './room';

const clueWord = z.string().min(1).max(40);
const clueCount = z.number().int().min(0).max(23);
const clueId = z.string().min(1).max(32);
const cardId = z.string().min(1).max(16);
const targetPlayerId = z.string().min(1).max(64);
const hatTeam = z.enum(['red', 'blue', 'green', 'yellow']);
const hatOutcome = z.enum(['guessed', 'skipped', 'timeout']);
const hatEntryId = z.string().min(1).max(32);

const codenamesActionOptions = [
  z.strictObject({ type: z.literal('submit_clue'), word: clueWord, count: clueCount }),
  z.strictObject({ type: z.literal('captain_edit_clue'), clueId, word: clueWord, count: clueCount }),
  z.strictObject({ type: z.literal('host_edit_clue'), clueId, word: clueWord, count: clueCount }),
  z.strictObject({ type: z.literal('toggle_ping'), cardId }),
  z.strictObject({ type: z.literal('ping_card'), cardId }),
  z.strictObject({ type: z.literal('reveal_card'), cardId }),
  z.strictObject({ type: z.literal('end_turn') }),
  z.strictObject({ type: z.literal('skip_turn') }),
  z.strictObject({ type: z.literal('toggle_timer_pause') }),
  z.strictObject({
    type: z.literal('file_dispute'),
    clueId,
    reason: z.string().max(200).default(''),
  }),
  z.strictObject({
    type: z.literal('resolve_dispute'),
    disputeId: z.number().int().positive(),
    uphold: z.boolean(),
  }),
  z.strictObject({ type: z.literal('select_bonus_card'), cardId }),
  z.strictObject({ type: z.literal('confirm_bonus_reveal') }),
] as const;

const hatDisputeId = z.string().min(1).max(32);

const hatActionOptions = [
  z.strictObject({ type: z.literal('hat_join_team'), team: hatTeam, targetPlayerId: targetPlayerId.optional() }),
  z.strictObject({ type: z.literal('hat_join_solo'), targetPlayerId: targetPlayerId.optional() }),
  z.strictObject({ type: z.literal('hat_leave_team'), targetPlayerId: targetPlayerId.optional() }),
  z.strictObject({ type: z.literal('hat_set_explainer'), team: hatTeam, targetPlayerId }),
  z.strictObject({
    type: z.literal('hat_configure'),
    format: z.enum(['teams', 'solo']).optional(),
    endless: z.boolean().optional(),
    goalMode: z.enum(['score', 'rounds']).optional(),
    teamCount: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
    targetScore: z.number().int().min(10).max(100).optional(),
    targetRounds: z.number().int().min(2).max(10).optional(),
    turnSeconds: z.number().int().min(20).max(120).optional(),
    skipPenalty: z.union([z.literal(0), z.literal(-1)]).optional(),
    freeSkipsPerTurn: z.number().int().min(1).max(10).optional(),
  }),
  z.strictObject({ type: z.literal('hat_toggle_ready') }),
  z.strictObject({ type: z.literal('hat_force_start_turn') }),
  z.strictObject({
    type: z.literal('hat_set_active_turn'),
    team: hatTeam.optional(),
    explainerId: targetPlayerId.optional(),
  }),
  z.strictObject({ type: z.literal('hat_replay_turn') }),
  z.strictObject({ type: z.literal('hat_end_game') }),
  z.strictObject({ type: z.literal('hat_mark_word'), outcome: z.enum(['guessed', 'skipped']) }),
  z.strictObject({ type: z.literal('hat_toggle_pause') }),
  z.strictObject({ type: z.literal('hat_toggle_log_outcome'), entryId: hatEntryId, outcome: hatOutcome }),
  z.strictObject({
    type: z.literal('hat_file_dispute'),
    entryId: hatEntryId,
    reason: z.string().max(200).optional(),
  }),
  z.strictObject({
    type: z.literal('hat_resolve_dispute'),
    disputeId: hatDisputeId,
    uphold: z.boolean(),
  }),
  z.strictObject({ type: z.literal('hat_finish_turn') }),
] as const;

export const CodenamesActionSchema = z.discriminatedUnion('type', codenamesActionOptions);
export type CodenamesActionDTO = z.infer<typeof CodenamesActionSchema>;

export const HatActionSchema = z.discriminatedUnion('type', hatActionOptions);
export type HatActionDTO = z.infer<typeof HatActionSchema>;

/**
 * Авторитетные игровые действия всех подключённых плагинов (Кодик + Шляпа).
 * `filedByLabel` не принимается от клиента: сервер формирует его из
 * аутентифицированного участника (имя + команда).
 */
export const GameActionSchema = z.discriminatedUnion('type', [
  ...codenamesActionOptions,
  ...hatActionOptions,
]);
export type GameAction = z.infer<typeof GameActionSchema>;

/** Рассадка: роль, команда, освобождение слота капитана. */
export const SeatChangeSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('set_slot'),
    targetPlayerId,
    team: TeamSchema,
    role: z.enum(['captain', 'operative']),
  }),
  z.strictObject({ action: z.literal('set_role'), targetPlayerId, role: PlayerRoleSchema }),
  z.strictObject({ action: z.literal('set_team'), targetPlayerId, team: TeamSchema }),
  z.strictObject({ action: z.literal('free_captain'), team: TeamSchema }),
]);
export type SeatChange = z.infer<typeof SeatChangeSchema>;

/** Персональные данные участника: никнейм и цвет. */
export const MemberUpdateSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('rename'), targetPlayerId, name: z.string().min(1).max(40) }),
  z.strictObject({ action: z.literal('set_color'), targetPlayerId, color: PlayerColorSchema }),
]);
export type MemberUpdate = z.infer<typeof MemberUpdateSchema>;

/** Настройки комнаты (только хост). Смена mode/timerConfig начинает новую партию. */
export const UpdateSettingsSchema = z
  .strictObject({
    mode: GameModeSchema.optional(),
    packSlugs: z.array(WordPackSlugSchema).min(1).max(8).optional(),
    timerConfig: TimerConfigSchema.partial().optional(),
    boardLayout: BoardLayoutConfigSchema.optional(),
    rolesLocked: z.boolean().optional(),
    chatEnabled: z.boolean().optional(),
    ruleTags: z.array(z.string()).optional(),
    privacy: RoomPrivacySchema.optional(),
    password: z.string().max(64).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Пустой набор настроек');
export type UpdateSettings = z.infer<typeof UpdateSettingsSchema>;

/** Действия хоста (только хост). */
export const HostActionSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('new_game') }),
  z.strictObject({ action: z.literal('reshuffle_words') }),
  z.strictObject({ action: z.literal('kick'), targetPlayerId }),
  z.strictObject({ action: z.literal('ban'), targetPlayerId }),
  z.strictObject({ action: z.literal('unban'), targetPlayerId }),
  z.strictObject({ action: z.literal('transfer_host'), targetPlayerId }),
]);
export type HostAction = z.infer<typeof HostActionSchema>;

/** Чат: транспортный лимит 300, сервер очищает и обрезает до 100. */
export const ChatSendSchema = z.strictObject({
  text: z.string().min(1).max(CHAT_MAX_LENGTH),
});
export type ChatSend = z.infer<typeof ChatSendSchema>;

export const TimePingSchema = z.strictObject({
  clientSentAt: z.number().finite().nonnegative(),
});
export type TimePing = z.infer<typeof TimePingSchema>;

export interface TimePong {
  clientSentAt: number;
  serverReceivedAt: number;
  serverSentAt: number;
}
