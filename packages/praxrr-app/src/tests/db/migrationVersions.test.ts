import { assert, assertEquals, assertRejects, assertThrows } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { assertUniqueMigrationVersions, loadMigrations, migrationRunner, runMigrations } from '#db/migrations.ts';
import type { Migration } from '#db/migrations.ts';

const RETIRED_LIDARR_OP_FILENAME = '20260216_enforce_native_lidarr_quality_mappings.sql';

/**
 * Point the db singleton at a scratch SQLite file under a fresh temp base path, invoke the test
 * body, then tear the connection down.
 */
function tempDbTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/migration-versions-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });

      db.close();
      config.setBasePath(tempBasePath);

      try {
        await db.initialize();
        await fn();
      } finally {
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

function stubMigration(version: number, name: string): Migration {
  return { version, name, up: 'SELECT 1;' };
}

function hasExternalUrlColumn(): boolean {
  const columns = db.query<{ name: string }>('PRAGMA table_info(arr_instances)');
  return columns.some((column) => column.name === 'external_url');
}

function retiredLidarrOpCount(): number {
  const row = db.queryFirst<{ count: number }>(
    'SELECT COUNT(*) AS count FROM pcd_ops WHERE filename = ?',
    RETIRED_LIDARR_OP_FILENAME
  );
  return row?.count ?? 0;
}

function recorded20260216(): Array<{ name: string }> {
  return db.query<{ name: string }>('SELECT name FROM migrations WHERE version = 20260216');
}

Deno.test('every registered migration has a unique version', () => {
  const migrations = loadMigrations();
  const versions = migrations.map((migration) => migration.version);
  assertEquals(new Set(versions).size, versions.length);
});

Deno.test('20260216 is registered once, as the arr_instances external_url migration', () => {
  const matches = loadMigrations().filter((migration) => migration.version === 20260216);
  assertEquals(
    matches.map((migration) => migration.name),
    ['Add external_url to arr_instances']
  );
});

Deno.test('assertUniqueMigrationVersions names every duplicated version', () => {
  const error = assertThrows(
    () =>
      assertUniqueMigrationVersions([
        stubMigration(1, 'first'),
        stubMigration(2, 'second'),
        stubMigration(1, 'first again'),
      ]),
    Error
  );
  assert(error.message.includes('1 ("first" and "first again")'), error.message);
});

Deno.test('assertUniqueMigrationVersions accepts distinct versions', () => {
  assertUniqueMigrationVersions([stubMigration(1, 'first'), stubMigration(2, 'second')]);
});

tempDbTest('runner refuses a migration list with a duplicate version and applies nothing', async () => {
  await assertRejects(
    () => migrationRunner.up([stubMigration(1, 'first'), stubMigration(1, 'shadowed')]),
    Error,
    'Duplicate migration version'
  );
  assertEquals(migrationRunner.getCurrentVersion(), 0);
});

tempDbTest('fresh install: external_url exists and the retired Lidarr op is never seeded', async () => {
  await runMigrations();

  assert(hasExternalUrlColumn(), 'arr_instances.external_url should exist');
  assertEquals(retiredLidarrOpCount(), 0);
  assertEquals(recorded20260216(), [{ name: 'Add external_url to arr_instances' }]);
});

tempDbTest('upgrade with a linked database: external_url added and the retired Lidarr op stays absent', async () => {
  const all = loadMigrations();

  // Stop just before the 20260216 slot, then link a PCD database so a seed-op migration at
  // 20260216 would have had a row to insert against.
  await runMigrations(all.filter((migration) => migration.version < 20260216));
  db.execute(
    `INSERT INTO database_instances (uuid, name, repository_url, local_path)
     VALUES ('migration-versions-test', 'Migration Versions Test', 'https://example.invalid/db.git', '/tmp/none')`
  );
  assert(!hasExternalUrlColumn(), 'external_url should not exist before 20260216');

  await runMigrations();

  assert(hasExternalUrlColumn(), 'arr_instances.external_url should exist after upgrade');
  assertEquals(retiredLidarrOpCount(), 0);
  assertEquals(recorded20260216(), [{ name: 'Add external_url to arr_instances' }]);

  // A second pass is a no-op.
  await runMigrations();
  assertEquals(retiredLidarrOpCount(), 0);
});
