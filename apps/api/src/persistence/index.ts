export type { Persistence } from './memory';
export { memoryPersistence } from './memory';
export { externalPersistence } from './external';

import { externalPersistence } from './external';
import { memoryPersistence, type Persistence } from './memory';

export interface CreatePersistenceConfig {
  persistence: 'auto' | 'memory' | 'external';
  redisUrl: string;
  databaseUrl: string;
  sessionTtlSeconds: number;
  roomTtlSeconds: number;
}

/**
 * Выбор хранилища: memory для тестов/локальной отладки, external для
 * Redis+Postgres. При auto деградируем в память, но громко предупреждаем.
 */
export async function createPersistence(config: CreatePersistenceConfig): Promise<Persistence> {
  if (config.persistence === 'memory') {
    return memoryPersistence(config);
  }

  try {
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
