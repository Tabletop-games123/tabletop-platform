import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import type { PoolConfig } from 'pg';

import type { UserStats } from '@tabletop/shared';

import type { MatchFinishInput, MatchParticipant, MatchRepository } from '../rooms/types';
import { addStats } from '../users/types';
import * as schema from './schema';

export type Database = ReturnType<typeof drizzle<typeof schema>>;

export function createPool(url: string): Pool {
  const ssl = sslForUrl(url);
  return new Pool({
    connectionString: url,
    application_name: 'tabletop-api',
    max: 5,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 5_000,
    // Страховка от зависших запросов и транзакций: лучше ошибка, чем вечно
    // занятое соединение пула.
    options: '-c statement_timeout=5000 -c idle_in_transaction_session_timeout=10000',
    ...(ssl ? { ssl } : {}),
  });
}

/** Neon отдаёт URL с sslmode=require; явно переносим режим в конфиг pg. */
function sslForUrl(url: string): PoolConfig['ssl'] | undefined {
  try {
    const mode = new URL(url).searchParams.get('sslmode');
    if (!mode || mode === 'disable') return undefined;
    return {
      rejectUnauthorized: mode === 'verify-full' || mode === 'verify-ca',
    };
  } catch {
    return undefined;
  }
}

export function createDb(pool: Pool): Database {
  return drizzle(pool, { schema });
}

const DDL = `
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  discord_id TEXT NOT NULL UNIQUE,
  discord_username TEXT NOT NULL,
  avatar_url TEXT,
  display_name TEXT NOT NULL,
  cosmetics JSONB NOT NULL,
  stats JSONB NOT NULL,
  entitlements JSONB,
  is_banned BOOLEAN NOT NULL DEFAULT FALSE,
  ban_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS entitlements JSONB;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_banned BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS ban_reason TEXT;
CREATE TABLE IF NOT EXISTS content_packs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id TEXT NOT NULL,
  author_id UUID,
  title TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'ru',
  status TEXT NOT NULL DEFAULT 'verified',
  tags TEXT[],
  likes_count INTEGER NOT NULL DEFAULT 0,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token TEXT NOT NULL UNIQUE,
  player_id TEXT NOT NULL,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  nickname TEXT NOT NULL,
  avatar_url TEXT,
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS badges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  label TEXT NOT NULL,
  variant TEXT NOT NULL DEFAULT 'neutral',
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO badges (slug, type, label, variant, description) VALUES
  ('discord', 'tag', 'Discord', 'discord', 'Привязан Discord'),
  ('early_player', 'tag', 'Ранний игрок', 'warning', 'Зарегистрирован в v1'),
  ('ten_wins', 'tag', '10 побед', 'accent', 'Будущее достижение')
ON CONFLICT (slug) DO NOTHING;
CREATE TABLE IF NOT EXISTS match_summaries (
  id UUID PRIMARY KEY,
  room_code TEXT NOT NULL,
  game_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  pack_id UUID,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ NOT NULL,
  winner_meta JSONB NOT NULL,
  participants JSONB NOT NULL
);
CREATE TABLE IF NOT EXISTS match_facts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES match_summaries(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  fact_type TEXT NOT NULL,
  actor_id TEXT,
  data JSONB NOT NULL,
  UNIQUE (match_id, seq)
);
CREATE TABLE IF NOT EXISTS match_replays (
  match_id UUID PRIMARY KEY REFERENCES match_summaries(id) ON DELETE CASCADE,
  engine_version INTEGER NOT NULL,
  match_seed INTEGER NOT NULL,
  initial_snapshot JSONB NOT NULL,
  actions JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS profile_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS friendships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (requester_id, addressee_id),
  UNIQUE (addressee_id, requester_id),
  CHECK (requester_id <> addressee_id),
  CHECK (status IN ('pending', 'accepted'))
);
CREATE INDEX IF NOT EXISTS match_facts_match_id_idx ON match_facts (match_id);
CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);
CREATE INDEX IF NOT EXISTS admin_audit_logs_created_idx ON admin_audit_logs (created_at);
CREATE INDEX IF NOT EXISTS match_summaries_finished_at_idx ON match_summaries (finished_at);
CREATE INDEX IF NOT EXISTS profile_comments_profile_created_idx ON profile_comments (profile_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS friendships_addressee_status_idx ON friendships (addressee_id, status);
CREATE INDEX IF NOT EXISTS friendships_requester_status_idx ON friendships (requester_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_reverse_idx ON friendships (addressee_id, requester_id);
`;

export async function ensureSchema(pool: Pool): Promise<void> {
  await pool.query(DDL);
}

const REPLAY_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class PostgresMatchRepository implements MatchRepository {
  constructor(private readonly db: Database) {}

  async persistMatchFinish(input: MatchFinishInput): Promise<void> {
    await this.db.transaction(async (tx) => {
      const inserted = await tx.insert(schema.matchSummaries).values({
        id: input.matchId,
        roomCode: input.roomCode,
        gameId: input.gameId,
        mode: input.mode,
        startedAt: new Date(input.startedAt),
        finishedAt: new Date(input.finishedAt),
        winnerMeta: { winner: input.winner, reason: input.reason },
        participants: input.participants,
      }).onConflictDoNothing().returning({ id: schema.matchSummaries.id });

      if (input.facts.length > 0) {
        await tx.insert(schema.matchFacts).values(
          input.facts.map((fact, index) => ({
            matchId: input.matchId,
            seq: index,
            factType: fact.type,
            actorId: fact.actorId,
            data: fact.data,
          })),
        ).onConflictDoNothing();
      }

      await tx.insert(schema.matchReplays).values({
        matchId: input.matchId,
        engineVersion: input.engineVersion,
        matchSeed: input.seed,
        initialSnapshot: input.initialSnapshot ?? {
          seed: input.seed,
          mode: input.mode,
        },
        actions: input.actions,
        expiresAt: new Date(input.finishedAt + REPLAY_TTL_MS),
      }).onConflictDoNothing();

      // Статистика — часть идемпотентной фиксации матча. Повторная доставка
      // из outbox не создаёт summary и не начисляет игры/часы второй раз.
      if (inserted.length > 0) {
        await applyParticipantsStats(tx, input);
      }
    });
  }

  async close(): Promise<void> {
    return undefined;
  }
}

async function applyParticipantsStats(
  tx: Parameters<Parameters<Database['transaction']>[0]>[0],
  input: MatchFinishInput,
): Promise<void> {
  const winner = input.winner;
  const playedSeconds = Math.max(0, Math.round((input.finishedAt - input.startedAt) / 1000));
  for (const participant of input.participants) {
    if (!isScoredParticipant(participant)) {
      continue;
    }
    const [row] = await tx
      .select({ stats: schema.users.stats })
      .from(schema.users)
      .where(eq(schema.users.id, participant.userId))
      .limit(1)
      .for('update');
    if (!row) {
      continue;
    }
    await tx.update(schema.users).set({
      stats: addStats(row.stats as UserStats, {
        gameId: input.gameId,
        playedSeconds,
        gamesPlayed: 1,
        wins: winner === participant.team ? 1 : 0,
        captainGames: participant.role === 'captain' ? 1 : 0,
        guesserGames: participant.role === 'operative' ? 1 : 0,
      }),
      updatedAt: new Date(),
    }).where(eq(schema.users.id, participant.userId));
  }
}

function isScoredParticipant(
  participant: MatchParticipant,
): participant is MatchParticipant & { userId: string; team: string } {
  return Boolean(
    participant.userId
    && participant.team
    && participant.role !== 'spectator',
  );
}
