import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  discordId: text('discord_id').notNull().unique(),
  discordUsername: text('discord_username').notNull(),
  avatarUrl: text('avatar_url'),
  displayName: text('display_name').notNull(),
  cosmetics: jsonb('cosmetics').notNull(),
  stats: jsonb('stats').notNull(),
  entitlements: jsonb('entitlements'),
  isBanned: boolean('is_banned').notNull().default(false),
  banReason: text('ban_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    token: text('token').notNull().unique(),
    playerId: text('player_id').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    nickname: text('nickname').notNull(),
    avatarUrl: text('avatar_url'),
    ipHash: text('ip_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('sessions_expires_at_idx').on(table.expiresAt),
  ],
);

export const adminAuditLogs = pgTable(
  'admin_audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    adminUserId: uuid('admin_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    payload: jsonb('payload'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('admin_audit_logs_created_idx').on(table.createdAt),
  ],
);

export const badges = pgTable('badges', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  type: text('type').notNull(),
  label: text('label').notNull(),
  variant: text('variant').notNull().default('neutral'),
  description: text('description').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

export const cosmeticAssets = pgTable('cosmetic_assets', {
  id: uuid('id').primaryKey().defaultRandom(),
  mimeType: text('mime_type').notNull(),
  data: bytea('data').notNull(),
  size: integer('size').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const cosmetics = pgTable('cosmetics', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  category: text('category').notNull(),
  label: text('label').notNull(),
  description: text('description').notNull().default(''),
  styleConfig: jsonb('style_config').notNull().default({}),
  assetId: uuid('asset_id').references(() => cosmeticAssets.id, { onDelete: 'set null' }),
  grantMode: text('grant_mode').notNull().default('all'),
  grantRule: text('grant_rule'),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const userCosmetics = pgTable(
  'user_cosmetics',
  {
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    cosmeticId: uuid('cosmetic_id').notNull().references(() => cosmetics.id, { onDelete: 'cascade' }),
    grantedBy: uuid('granted_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.cosmeticId] }),
  ],
);

export const contentPacks = pgTable('content_packs', {
  id: uuid('id').primaryKey().defaultRandom(),
  gameId: text('game_id').notNull(),
  authorId: uuid('author_id'),
  title: text('title').notNull(),
  language: text('language').notNull().default('ru'),
  status: text('status').notNull().default('verified'),
  tags: text('tags').array(),
  likesCount: integer('likes_count').notNull().default(0),
  payload: jsonb('payload').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const matchSummaries = pgTable('match_summaries', {
  id: uuid('id').primaryKey(),
  roomCode: text('room_code').notNull(),
  gameId: text('game_id').notNull(),
  mode: text('mode').notNull(),
  packId: uuid('pack_id'),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }).notNull(),
  winnerMeta: jsonb('winner_meta').notNull(),
  participants: jsonb('participants').notNull(),
});

export const matchFacts = pgTable(
  'match_facts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    matchId: uuid('match_id').notNull().references(() => matchSummaries.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    factType: text('fact_type').notNull(),
    actorId: text('actor_id'),
    data: jsonb('data').notNull(),
  },
  (table) => [
    uniqueIndex('match_facts_match_id_seq_idx').on(table.matchId, table.seq),
  ],
);

export const matchReplays = pgTable('match_replays', {
  matchId: uuid('match_id').primaryKey().references(() => matchSummaries.id, { onDelete: 'cascade' }),
  engineVersion: integer('engine_version').notNull(),
  matchSeed: integer('match_seed').notNull(),
  initialSnapshot: jsonb('initial_snapshot').notNull(),
  actions: jsonb('actions').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const profileComments = pgTable(
  'profile_comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    profileUserId: uuid('profile_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    authorUserId: uuid('author_user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    content: text('content').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('profile_comments_profile_created_idx').on(table.profileUserId, table.createdAt),
  ],
);

export const friendships = pgTable(
  'friendships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requesterId: uuid('requester_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    addresseeId: uuid('addressee_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').$type<'pending' | 'accepted'>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('friendships_pair_idx').on(table.requesterId, table.addresseeId),
    uniqueIndex('friendships_pair_reverse_idx').on(table.addresseeId, table.requesterId),
    index('friendships_addressee_status_idx').on(table.addresseeId, table.status),
    index('friendships_requester_status_idx').on(table.requesterId, table.status),
  ],
);
