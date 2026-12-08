import { Database } from '@jsr/db__sqlite';
import { Kysely } from 'kysely';
import { DenoSqlite3Dialect } from '@soapbox/kysely-deno-sqlite';
import type { PCDDatabase } from '#shared/pcd/types.ts';
import type { PCDCache } from '#pcd/index.ts';

/** A stub PCD cache backed by an in-memory SQLite database. */
export interface CacheFixture {
  cache: PCDCache;
  destroy: () => Promise<void>;
}

export interface CacheFixtureOptions {
  /** Add an `isBuilt()` stub that returns true, for code that checks the cache is ready. */
  isBuilt?: boolean;
}

/**
 * Create a stub PCD cache over an in-memory SQLite database seeded with `schemaAndDataSql`.
 * Only `kb` (and optionally `isBuilt`) is provided; call `destroy()` when done.
 */
export function createCacheFixture(schemaAndDataSql: string, options: CacheFixtureOptions = {}): CacheFixture {
  const db = new Database(':memory:', { int64: true });
  const kb = new Kysely<PCDDatabase>({
    dialect: new DenoSqlite3Dialect({
      database: db,
    }),
  });

  db.exec(schemaAndDataSql);

  const cache = options.isBuilt ? { kb, isBuilt: () => true } : { kb };

  return {
    cache: cache as unknown as PCDCache,
    destroy: async () => {
      await kb.destroy();
      db.close();
    },
  };
}
