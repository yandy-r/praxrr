import { assert, assertEquals, assertThrows } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { githubCacheQueries } from '#db/queries/githubCache.ts';
import { getCachedReleases, STALE_RETENTION_MINUTES } from '#lib/server/utils/github/cache.ts';

/**
 * Point the db singleton at a scratch SQLite file, run the migration chain (so github_cache
 * exists), invoke the body, then tear the connection down. Mirrors webauthn.test.ts.
 */
function migratedTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({
    name,
    sanitizeResources: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/github-cache-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });

      db.close();
      config.setBasePath(tempBasePath);

      try {
        await db.initialize();
        await runMigrations();
        await fn();
      } finally {
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

/** Insert a row whose expiry is `expiresOffsetMinutes` from now (negative = already expired). */
function seedRow(cacheKey: string, expiresOffsetMinutes: number): void {
  db.execute(
    `INSERT INTO github_cache (cache_key, cache_type, data, expires_at)
     VALUES (?, 'avatar', 'x', datetime('now', ? || ' minutes'))`,
    cacheKey,
    String(expiresOffsetMinutes)
  );
}

function keys(): string[] {
  return db
    .query<{ cache_key: string }>('SELECT cache_key FROM github_cache ORDER BY cache_key')
    .map((row) => row.cache_key);
}

migratedTest('deleteExpired() removes every expired row and keeps live rows', () => {
  seedRow('live', 60);
  seedRow('just-expired', -1);
  seedRow('long-expired', -60 * 24 * 30);

  assertEquals(githubCacheQueries.deleteExpired(), 2);
  assertEquals(keys(), ['live']);
});

migratedTest('deleteExpired(grace) keeps rows expired within the grace window', () => {
  seedRow('live', 60);
  seedRow('recently-expired', -30);
  seedRow('long-expired', -60 * 24 * 30);

  assertEquals(githubCacheQueries.deleteExpired(STALE_RETENTION_MINUTES), 1);
  assertEquals(keys(), ['live', 'recently-expired']);
});

migratedTest('deleteExpired rejects a negative or fractional grace', () => {
  assertThrows(() => githubCacheQueries.deleteExpired(-1), RangeError);
  assertThrows(() => githubCacheQueries.deleteExpired(1.5), RangeError);
});

migratedTest('a cache write prunes rows expired beyond the stale retention window', async () => {
  seedRow('recently-expired', -30);
  seedRow('long-expired', -(STALE_RETENTION_MINUTES + 60));

  const fakeFetch = (() =>
    Promise.resolve(
      new Response(
        JSON.stringify([
          { tag_name: 'v1.0.0', name: 'v1', published_at: '2026-01-01', html_url: 'https://x', prerelease: false },
        ]),
        { status: 200 }
      )
    )) as typeof globalThis.fetch;

  const releases = await getCachedReleases('example-owner', 'example-repo', fakeFetch);
  assertEquals(releases.length, 1);

  const remaining = keys();
  assert(remaining.includes('releases:example-owner/example-repo'), 'new entry should be stored');
  assert(remaining.includes('recently-expired'), 'stale row within retention should survive');
  assert(!remaining.includes('long-expired'), 'row past retention should be pruned');
});
