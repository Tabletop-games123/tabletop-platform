import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import type { MatchFinishInput, MatchRepository } from '../rooms/types';
import * as schema from './schema';

export type Database = ReturnType<typeof drizzle<typeof schema>>;

export function createPool(url: string): Pool {
  return new Pool({
    connectionString: url,
    application_name: 'tabletop-api',
    max: 5,
    idleTimeoutMillis: 20_000,
    connectionTimeoutMillis: 5_000,
    // Страховка от зависших запросов и транзакций: лучше ошибка, чем вечно
    // занятое соединение пула.
    options: '-c statement_timeout=5000 -c idle_in_transaction_session_timeout=10000',
  });
}

export function createDb(pool: Pool): Database {
  return drizzle(pool, { schema });
}

const DDL = `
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
CREATE INDEX IF NOT EXISTS match_facts_match_id_idx ON match_facts (match_id);
CREATE INDEX IF NOT EXISTS match_summaries_finished_at_idx ON match_summaries (finished_at);
`;

export async function ensureSchema(pool: Pool): Promise<void> {
  await pool.query(DDL);
}

const REPLAY_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class PostgresMatchRepository implements MatchRepository {
  constructor(private readonly db: Database) {}

  async persistMatchFinish(input: MatchFinishInput): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.insert(schema.matchSummaries).values({
        id: input.matchId,
        roomCode: input.roomCode,
        gameId: input.gameId,
        mode: input.mode,
        startedAt: new Date(input.startedAt),
        finishedAt: new Date(input.finishedAt),
        winnerMeta: { winner: input.winner, reason: input.reason },
        participants: input.participants,
      }).onConflictDoNothing();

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
    });
  }

  async close(): Promise<void> {
    return undefined;
  }
}
