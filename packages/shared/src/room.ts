import { z } from 'zod';

import type { PublicProfile } from './profiles';

export const TeamSchema = z.enum(['red', 'blue']);
export type Team = z.infer<typeof TeamSchema>;

export const PlayerRoleSchema = z.enum(['captain', 'operative', 'spectator']);
export type PlayerRole = z.infer<typeof PlayerRoleSchema>;

export const GameModeSchema = z.enum(['casual', 'advanced']);
export type GameMode = z.infer<typeof GameModeSchema>;

export const WordPackSlugSchema = z.string().min(1).max(64);
export const DEFAULT_PACK_SLUGS = ['cluekeys-base-ru'] as const;

export const RoomPrivacySchema = z.enum(['public', 'unlisted', 'private']);
export type RoomPrivacy = z.infer<typeof RoomPrivacySchema>;

export const GameIdSchema = z.string().min(1).max(40);
export type GameId = z.infer<typeof GameIdSchema>;

export const TimerConfigSchema = z.strictObject({
  enabled: z.boolean(),
  firstCaptainSeconds: z.number().int().min(10).max(600),
  captainSeconds: z.number().int().min(10).max(600),
  guessSeconds: z.number().int().min(10).max(600),
  correctBonusSeconds: z.number().int().min(0).max(120),
});
export type TimerConfigDTO = z.infer<typeof TimerConfigSchema>;

export const DEFAULT_TIMER_CONFIG: TimerConfigDTO = {
  enabled: true,
  firstCaptainSeconds: 120,
  captainSeconds: 60,
  guessSeconds: 60,
  correctBonusSeconds: 15,
};

export const RULE_TAG_MAX_LENGTH = 24;
export const RULE_TAGS_MAX_COUNT = 5;
export const RULE_TAG_PRESETS = [
  'Без мата',
  'Можно мемы',
  'Свои шутки',
  'Для новичков',
  'Без душнильства',
  'Быстрая игра',
  'Голос в Discord',
  '18+',
] as const;

export const BoardLayoutConfigSchema = z
  .strictObject({
    starting: z.number().int().min(1).max(23),
    second: z.number().int().min(1).max(23),
  })
  .refine((value) => value.starting + value.second <= 24, 'Сумма слов команд не должна превышать 24');
export type BoardLayoutConfigDTO = z.infer<typeof BoardLayoutConfigSchema>;
export const DEFAULT_BOARD_LAYOUT: BoardLayoutConfigDTO = { starting: 10, second: 9 };

export const RoomSettingsSchema = z.strictObject({
  mode: GameModeSchema,
  packSlugs: z.array(WordPackSlugSchema).min(1).max(8),
  timerConfig: TimerConfigSchema,
  boardLayout: BoardLayoutConfigSchema.optional(),
  rolesLocked: z.boolean(),
  chatEnabled: z.boolean(),
  ruleTags: z.array(z.string()).optional(),
});
export type RoomSettingsDTO = z.infer<typeof RoomSettingsSchema>;

export const DEFAULT_ROOM_SETTINGS: RoomSettingsDTO & {
  ruleTags: string[];
  boardLayout: BoardLayoutConfigDTO;
} = {
  mode: 'casual',
  packSlugs: [...DEFAULT_PACK_SLUGS],
  timerConfig: DEFAULT_TIMER_CONFIG,
  boardLayout: DEFAULT_BOARD_LAYOUT,
  rolesLocked: false,
  chatEnabled: true,
  ruleTags: [],
};

/** Доступ к комнате: публичная в индексе, по ссылке или по ссылке+паролю. */
export interface RoomPolicyDTO {
  mode: 'casual' | 'ranked';
  allowGuests: boolean;
  allowMidGameJoin: boolean;
  allowPause: boolean;
  allowHostOverride: boolean;
  isolateSpectatorChat: boolean;
  /** Абстрактные флаги прав пользователя (без привязки к платёжке). */
  hasPlus: boolean;
  unlockedDecks: string[];
}

export const DEFAULT_ROOM_POLICY: RoomPolicyDTO = {
  mode: 'casual',
  allowGuests: true,
  allowMidGameJoin: true,
  allowPause: true,
  allowHostOverride: true,
  isolateSpectatorChat: false,
  hasPlus: false,
  unlockedDecks: [],
};

export const NICKNAME_MAX_LENGTH = 25;
export const ROOM_CODE_LENGTH = 6;
export const CHAT_MAX_LENGTH = 100;

const CONTROL_AND_BIDI = /[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const COMBINING_RUN = /(\p{M}{2})\p{M}+/gu;

/** Единая нормализация пользовательского ввода (ники, чат, причины). */
export function normalizeUserText(value: string, maxLength: number): string {
  return Array.from(
    value
      .normalize('NFKC')
      .replace(CONTROL_AND_BIDI, ' ')
      .replace(COMBINING_RUN, '$1')
      .replace(/\s+/gu, ' ')
      .trim(),
  )
    .slice(0, maxLength)
    .join('')
    .trimEnd();
}

/** Нормализация и валидация тегов правил комнаты: 1..24 символа, до 5 тегов, без дублей (без учёта регистра). */
export function normalizeRuleTags(rawTags: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawTags) {
    const clean = normalizeUserText(String(raw ?? ''), RULE_TAG_MAX_LENGTH);
    if (!clean) {
      continue;
    }
    const key = clean.toLocaleLowerCase('ru-RU');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(clean);
    if (result.length >= RULE_TAGS_MAX_COUNT) {
      break;
    }
  }
  return result;
}

export const RESERVED_NICKNAMES = [
  'everyone',
  'all',
  'team',
  'here',
  'system',
  'admin',
  'host',
] as const;

export function isReservedNickname(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (RESERVED_NICKNAMES as readonly string[]).includes(normalized);
}

export const NicknameSchema = z
  .string()
  .transform((value) => normalizeUserText(value, NICKNAME_MAX_LENGTH))
  .pipe(
    z
      .string()
      .min(1)
      .max(NICKNAME_MAX_LENGTH)
      .refine((value) => !isReservedNickname(value), 'Этот никнейм зарезервирован системой'),
  );

export const RoomCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{4,32}$/, 'Код комнаты — 4–32 латинских букв, цифр, «-» или «_»');

const LEGACY_ROOM_CODE = /^[A-Za-z0-9]{6}$/;

/**
 * Каноническая форма ключа комнаты. Старые 6-символьные коды без дефисов
 * приводим к верхнему регистру; слаги и слотовые ключи сохраняем как есть.
 */
export function normalizeRoomKey(value: string): string {
  const trimmed = value.trim();
  return LEGACY_ROOM_CODE.test(trimmed) ? trimmed.toUpperCase() : trimmed;
}

export const PlayerColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Цвет должен быть в формате #rrggbb');

export const RoomStatusSchema = z.enum(['lobby', 'active', 'finished']);
export type RoomStatus = z.infer<typeof RoomStatusSchema>;

export const RoomKindSchema = z.enum(['ephemeral', 'persistent']);
export type RoomKind = z.infer<typeof RoomKindSchema>;

export interface RoomMemberDTO {
  playerId: string;
  nickname: string;
  role: PlayerRole;
  team: Team | null;
  connected: boolean;
  isHost: boolean;
  color: string;
  joinedAt: number;
  isAuthenticated?: boolean;
  profile?: PublicProfile | null;
  /** Аватар гостя, вычисленный сервером по хэшу IP. */
  avatarUrl?: string | null;
}

export interface RoomMetaDTO {
  code: string;
  gameId: GameId;
  hostPlayerId: string;
  status: RoomStatus;
  kind: RoomKind;
  pinPriority: number;
  mode: GameMode;
  packSlugs: string[];
  timerConfig: TimerConfigDTO;
  boardLayout?: BoardLayoutConfigDTO;
  rolesLocked: boolean;
  chatEnabled: boolean;
  ruleTags?: string[];
  privacy: RoomPrivacy;
  hasPassword: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SessionDTO {
  playerId: string;
  nickname: string;
  userId?: string | null;
  /** Готовая ссылка на аватар гостя; у аккаунта аватар приходит из профиля. */
  avatarUrl?: string | null;
}

export interface RoomSummaryDTO {
  code: string;
  gameId: GameId;
  status: RoomStatus;
  kind: RoomKind;
  pinPriority: number;
  mode: GameMode;
  privacy: RoomPrivacy;
  hasPassword: boolean;
  memberCount: number;
  activeCount: number;
  hostNickname: string;
  ruleTags?: string[];
}

/** Типизированные события лобби. Сервер не шлёт готовые строки — только коды и данные. */
export type LobbyJournalCode =
  | 'MEMBER_JOINED'
  | 'MEMBER_LEFT'
  | 'MEMBER_RENAMED'
  | 'MEMBER_KICKED'
  | 'MEMBER_BANNED'
  | 'MEMBER_UNBANNED'
  | 'HOST_TRANSFERRED'
  | 'HOST_AUTO_TRANSFERRED'
  | 'ROLES_LOCK_TOGGLED'
  | 'CHAT_TOGGLED'
  | 'CHAT_CLEARED_BY_HOST';

export interface LobbyJournalEntryDTO {
  id: number;
  ts: number;
  code: LobbyJournalCode;
  params: Record<string, string | number | boolean>;
}

export const CreateSessionSchema = z.strictObject({
  nickname: NicknameSchema,
});
export type CreateSessionInput = z.infer<typeof CreateSessionSchema>;

export const CreateRoomSchema = z.strictObject({
  gameId: GameIdSchema.default('cluekeys'),
  mode: GameModeSchema.default('casual'),
  packSlugs: z.array(WordPackSlugSchema).min(1).max(8).default([...DEFAULT_PACK_SLUGS]),
  timerConfig: TimerConfigSchema.partial().optional(),
  privacy: RoomPrivacySchema.default('unlisted'),
  password: z.string().min(1).max(64).optional(),
});
export type CreateRoomInput = z.infer<typeof CreateRoomSchema>;

export const JoinRoomSchema = z.strictObject({
  code: RoomCodeSchema,
  password: z.string().max(64).optional(),
});
export type JoinRoomInput = z.infer<typeof JoinRoomSchema>;
