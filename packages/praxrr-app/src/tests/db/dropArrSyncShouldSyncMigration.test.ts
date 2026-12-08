import { assert, assertEquals, assertFalse } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { loadMigrations, migrationRunner, runMigrations } from '#db/migrations.ts';
import { migration as dropArrSyncShouldSyncMigration } from '#db/migrations/20261206_drop_arr_sync_should_sync.ts';
import { arrSyncQueries } from '#db/queries/arrSync.ts';

const TABLES = [
  'arr_sync_quality_profiles_config',
  'arr_sync_delay_profiles_config',
  'arr_sync_metadata_profiles_config',
  'arr_sync_media_management',
] as const;

/**
 * Point the db singleton at a scratch SQLite file under a fresh temp base path, invoke the test
 * body, then tear the connection down. The body decides how much of the chain to run.
 */
function tempDbTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/drop-arr-sync-should-sync-${crypto.randomUUID()}`;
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

function columns(table: string): Map<string, { notnull: number; dflt_value: string | null }> {
  const rows = db.query<{ name: string; notnull: number; dflt_value: string | null }>(`PRAGMA table_info(${table})`);
  return new Map(rows.map((row) => [row.name, row]));
}

function seedLidarrInstance(): number {
  db.execute(
    "INSERT INTO arr_instances (name, type, url, api_key) VALUES ('synthetic-lidarr', 'lidarr', 'http://localhost:8686', '')"
  );
  const row = db.queryFirst<{ id: number }>("SELECT id FROM arr_instances WHERE name = 'synthetic-lidarr'");
  assert(row);
  return row.id;
}

Deno.test('migration 20261206 is registered directly after 20261205', () => {
  const migrations = loadMigrations();
  const previousIndex = migrations.findIndex((candidate) => candidate.version === 20261205);
  const dropIndex = migrations.findIndex((candidate) => candidate.version === 20261206);

  assert(previousIndex >= 0, 'migration 20261205 should be registered');
  assertEquals(dropIndex, previousIndex + 1);
  assertEquals(dropArrSyncShouldSyncMigration.version, 20261206);
});

tempDbTest('fresh install: arr sync tables have no should_sync; TRaSH sync keeps its own', async () => {
  await runMigrations();

  for (const table of TABLES) {
    const cols = columns(table);
    assertFalse(cols.has('should_sync'), table);
    assert(cols.has('sync_status'), table);
  }
  assert(columns('trash_guide_sync_config').has('should_sync'));
});

tempDbTest('upgrade keeps each row and its sync_status; the pending queue still works', async () => {
  await runMigrations(loadMigrations().filter((candidate) => candidate.version < 20261206));

  const instanceId = seedLidarrInstance();
  for (const table of TABLES) {
    db.execute(
      `INSERT INTO ${table} (instance_id, trigger, should_sync, sync_status) VALUES (?, 'manual', 1, 'pending')`,
      instanceId
    );
  }

  await runMigrations();

  for (const table of TABLES) {
    assertFalse(columns(table).has('should_sync'), table);
    const row = db.queryFirst<{ trigger: string; sync_status: string }>(
      `SELECT trigger, sync_status FROM ${table} WHERE instance_id = ?`,
      instanceId
    );
    assertEquals(row, { trigger: 'manual', sync_status: 'pending' }, table);
  }

  assertEquals(arrSyncQueries.claimQualityProfilesSync(instanceId), true);
  arrSyncQueries.completeQualityProfilesSync(instanceId);
  assertEquals(arrSyncQueries.getSyncConfigStatus(instanceId).qualityProfiles.syncStatus, 'idle');
  arrSyncQueries.setQualityProfilesStatusPending(instanceId);
  assertEquals(arrSyncQueries.getSyncConfigStatus(instanceId).qualityProfiles.syncStatus, 'pending');
});

tempDbTest('down re-adds should_sync as NOT NULL DEFAULT 0 and up drops it again', async () => {
  await runMigrations();
  const instanceId = seedLidarrInstance();
  for (const table of TABLES) {
    db.execute(`INSERT INTO ${table} (instance_id, trigger) VALUES (?, 'manual')`, instanceId);
  }

  await migrationRunner.down([dropArrSyncShouldSyncMigration], 20261205);
  for (const table of TABLES) {
    const restored = columns(table).get('should_sync');
    assert(restored, table);
    assertEquals(restored.notnull, 1, table);
    assertEquals(restored.dflt_value, '0', table);
    const row = db.queryFirst<{ should_sync: number }>(
      `SELECT should_sync FROM ${table} WHERE instance_id = ?`,
      instanceId
    );
    assertEquals(row?.should_sync, 0, table);
  }

  await runMigrations();
  for (const table of TABLES) assertFalse(columns(table).has('should_sync'), table);
});
