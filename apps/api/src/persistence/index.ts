export type { Persistence } from './memory';
export { memoryPersistence } from './memory';
export { externalPersistence } from './external';
export { postgresPersistence } from './postgres';

import { externalPersistence } from './external';
import { memoryPersistence, type Persistence } from './memory';
import { postgresPersistence } from './postgres';

export interface CreatePersistenceConfig {
  persistence: 'auto' | 'memory' | 'external';
  redisUrl: string;
  databaseUrl: string;
  sessionTtlSeconds: number;
  roomTtlSeconds: number;
}

/**
 * Выбор хранилища: memory для тестов/локальной отладки, external —
 * Postgres (+Redis, если REDIS_URL задан). Без Redis поднимается
 * postgres-only режим; при auto деградируем в память с предупреждением.
 */
export async function createPersistence(config: CreatePersistenceConfig): Promise<Persistence> {
  if (config.persistence === 'memory') {
    return memoryPersistence(config);
  }

  try {
    if (!config.redisUrl.trim()) {
      return await postgresPersistence(config);
    }
    return await externalPersistence(config);
  } catch (error) {
    if (config.persistence === 'external') {
      throw error;
    }
    console.warn(
      '[tabletop] Redis/Postgres недоступны, откат в память:',
      error instanceof Error ? error.message : error,
    );
    return memoryPersistence(config);
  }
}
