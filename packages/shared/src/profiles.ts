import { z } from 'zod';
import { RESERVED_NICKNAMES } from './room';

export interface UserCosmetics {
  bannerId: string;
  frameId: string;
  titleId: string | null;
  badgeIds: string[];
  /** Порядок и видимость значков; отсутствие — показывать все badgeIds. */
  visibleBadgeIds?: string[];
}

/** Абстрактные права пользователя: платёжка подключается позже. */
export interface UserEntitlements {
  hasPlus: boolean;
  unlockedDecks: string[];
}

export const DEFAULT_USER_ENTITLEMENTS: UserEntitlements = {
  hasPlus: false,
  unlockedDecks: [],
};

/** Статистика конкретной игры: матчи, победы и реально отыгранное время. */
export interface GameUserStats {
  gamesPlayed: number;
  wins: number;
  secondsPlayed: number;
}

export interface UserStats {
  gamesPlayed: number;
  wins: number;
  captainGames: number;
  guesserGames: number;
  byGame: Record<string, GameUserStats>;
}

export interface PublicProfile {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  cosmetics: UserCosmetics;
  stats: UserStats;
  createdAt: string;
  /** Вычисляется сервером только в /api/auth/me; клиентам не доверяем. */
  isAdmin?: boolean;
  /** Slug'и доступных косметических предметов (только в /api/auth/me). */
  availableCosmetics?: string[];
  /** Активный каталог косметики для клиентских редакторов. */
  cosmeticCatalog?: CosmeticItem[];
}

export interface CosmeticItem {
  id: string;
  slug: string;
  category: 'badge' | 'title' | 'frame' | 'banner';
  label: string;
  description: string;
  styleConfig: Record<string, unknown>;
  assetId: string | null;
}

export interface BannerOption {
  id: string;
  label: string;
  kind: 'neutral' | 'gradient' | 'pattern';
  className: string;
}

export interface CosmeticOption {
  id: string;
  label: string;
}

export interface TitleOption {
  id: string | null;
  label: string;
}

export interface BadgeOption {
  id: string;
  label: string;
  description: string;
}

export const BANNER_CATALOG: readonly BannerOption[] = [
  { id: 'default', label: 'Нейтральный', kind: 'neutral', className: 'profile-banner--default' },
  { id: 'sunrise', label: 'Рассвет', kind: 'gradient', className: 'profile-banner--sunrise' },
  { id: 'ocean', label: 'Океан', kind: 'gradient', className: 'profile-banner--ocean' },
  { id: 'aurora', label: 'Аврора', kind: 'gradient', className: 'profile-banner--aurora' },
  { id: 'ember', label: 'Угли', kind: 'gradient', className: 'profile-banner--ember' },
  { id: 'forest', label: 'Лес', kind: 'gradient', className: 'profile-banner--forest' },
  { id: 'grid', label: 'Сетка', kind: 'pattern', className: 'profile-banner--grid' },
  { id: 'waves', label: 'Волны', kind: 'pattern', className: 'profile-banner--waves' },
];

export const FRAME_CATALOG: readonly CosmeticOption[] = [
  { id: 'none', label: 'Без рамки' },
  { id: 'accent', label: 'Чернила' },
  { id: 'gold', label: 'Золото' },
  { id: 'neon', label: 'Неон' },
  { id: 'double', label: 'Призма' },
  { id: 'sunset', label: 'Закат' },
  { id: 'emerald', label: 'Изумруд' },
  { id: 'ruby', label: 'Рубин' },
  { id: 'supporter_gold', label: 'Позолота' },
  { id: 'supporter_prism', label: 'Эфир' },
];

export const TITLE_CATALOG: readonly TitleOption[] = [
  { id: null, label: 'Без титула' },
  { id: 'captain', label: 'Капитан' },
  { id: 'spy', label: 'Шпион' },
  { id: 'associations_master', label: 'Мастер ассоциаций' },
  { id: 'night_player', label: 'Ночной игрок' },
  { id: 'table_keeper', label: 'Хранитель стола' },
];

export const BADGE_CATALOG: readonly BadgeOption[] = [
  { id: 'discord', label: 'Discord', description: 'Привязал Discord' },
  { id: 'early_player', label: 'Ранний игрок', description: 'Зарегистрирован в v1' },
  { id: 'ten_wins', label: '10 побед', description: 'Будущее достижение' },
  { id: 'supporter', label: 'Меценат', description: 'Поддержал проект' },
  { id: 'heisenberg', label: 'Хайзенберг', description: 'Стильный химик' },
  { id: 'jesse', label: 'Джесси', description: 'Партнёр по делу' },
];

export const BANNER_IDS = BANNER_CATALOG.map((item) => item.id) as [string, ...string[]];
export const FRAME_IDS = FRAME_CATALOG.map((item) => item.id) as [string, ...string[]];
export const TITLE_IDS = TITLE_CATALOG.map((item) => item.id) as [string | null, ...(string | null)[]];
export const TITLE_VALUES = ['captain', 'spy', 'associations_master', 'night_player', 'table_keeper'] as [string, ...string[]];

export const DEFAULT_COSMETICS: UserCosmetics = {
  bannerId: 'default',
  frameId: 'none',
  titleId: null,
  badgeIds: ['discord', 'early_player'],
};

export const EMPTY_USER_STATS: UserStats = {
  gamesPlayed: 0,
  wins: 0,
  captainGames: 0,
  guesserGames: 0,
  byGame: {},
};

const GAME_TITLES: Readonly<Record<string, string>> = {
  cluekeys: 'Кодик',
  hat: 'Шляпа',
};

export function gameTitle(gameId: string): string {
  return GAME_TITLES[gameId] ?? gameId;
}

function nonNegativeInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

/**
 * Приводит JSONB-статистику к актуальной форме. Старые профили не содержали
 * `byGame`, поэтому чтение не должно падать и не должно терять суммы.
 */
export function normalizeUserStats(value: Partial<UserStats> | null | undefined): UserStats {
  const raw = (value ?? {}) as Partial<UserStats> & { byGame?: unknown };
  const byGame: Record<string, GameUserStats> = {};
  if (raw.byGame && typeof raw.byGame === 'object' && !Array.isArray(raw.byGame)) {
    for (const [gameId, stats] of Object.entries(raw.byGame as Record<string, unknown>)) {
      if (!gameId || gameId.length > 40 || !stats || typeof stats !== 'object' || Array.isArray(stats)) {
        continue;
      }
      const entry = stats as Partial<GameUserStats>;
      byGame[gameId] = {
        gamesPlayed: nonNegativeInt(entry.gamesPlayed),
        wins: nonNegativeInt(entry.wins),
        secondsPlayed: nonNegativeInt(entry.secondsPlayed),
      };
    }
  }
  return {
    gamesPlayed: nonNegativeInt(raw.gamesPlayed),
    wins: nonNegativeInt(raw.wins),
    captainGames: nonNegativeInt(raw.captainGames),
    guesserGames: nonNegativeInt(raw.guesserGames),
    byGame,
  };
}

const displayNameSchema = z
  .string()
  .trim()
  .min(2, 'Ник должен быть от 2 до 25 символов')
  .max(25, 'Ник должен быть от 2 до 25 символов')
  .refine((value) => !/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/u.test(value), {
    message: 'Ник содержит недопустимые символы',
  })
  .refine((value) => !(RESERVED_NICKNAMES as readonly string[]).includes(value.toLowerCase()), {
    message: 'Этот ник зарезервирован системой',
  });

const AVATAR_DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const COSMETIC_SLUG = /^[a-z0-9][a-z0-9_-]{0,39}$/i;

export const UpdateProfileSchema = z
  .strictObject({
    displayName: displayNameSchema.optional(),
    avatarDataUrl: z.string().max(700_000).regex(AVATAR_DATA_URL, 'Недопустимый формат аватарки').optional(),
    bannerId: z.string().regex(COSMETIC_SLUG, 'Недопустимый идентификатор баннера').optional(),
    frameId: z.string().regex(COSMETIC_SLUG, 'Недопустимый идентификатор рамки').optional(),
    titleId: z.string().max(40).nullable().optional(),
    visibleBadgeIds: z.array(z.string().max(40)).max(50).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Пустой набор настроек профиля');

export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

export function isKnownBanner(id: string): boolean {
  return BANNER_CATALOG.some((item) => item.id === id);
}

export function isKnownFrame(id: string): boolean {
  return FRAME_CATALOG.some((item) => item.id === id);
}

export function isKnownTitle(id: string | null): boolean {
  return TITLE_CATALOG.some((item) => item.id === id);
}

export function winRate(stats: UserStats): number {
  return stats.gamesPlayed > 0 ? Math.round((stats.wins / stats.gamesPlayed) * 100) : 0;
}
