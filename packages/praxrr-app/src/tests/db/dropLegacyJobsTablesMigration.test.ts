import { assert, assertEquals, assertFalse, assertThrows } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { loadMigrations, migrationRunner, runMigrations } from '#db/migrations.ts';
import { migration as dropLegacyJobsTablesMigration } from '#db/migrations/20261230_drop_legacy_jobs_tables.ts';

const LEGACY_TABLES = ['jobs', 'job_runs'] as const;
const LEGACY_INDEXES = [
  'idx_jobs_enabled',
  'idx_jobs_next_run',
  'idx_job_runs_job_id',
  'idx_job_runs_started_at',
  'idx_job_runs_status',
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
      const tempBasePath = `/tmp/praxrr-tests/drop-legacy-jobs-tables-${crypto.randomUUID()}`;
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

function schemaObjectNames(type: 'table' | 'index'): Set<string> {
  const rows = db.query<{ name: string }>('SELECT name FROM sqlite_master WHERE type = ?', type);
  return new Set(rows.map((row) => row.name));
}

Deno.test('migration 20261230 is registered directly after 20261218', () => {
  const migrations = loadMigrations();
  const previousIndex = migrations.findIndex((candidate) => candidate.version === 20261218);
  const dropIndex = migrations.findIndex((candidate) => candidate.version === 20261230);

  assert(previousIndex >= 0, 'migration 20261218 should be registered');
  assertEquals(dropIndex, previousIndex + 1);
  assertEquals(dropLegacyJobsTablesMigration.version, 20261230);
});

tempDbTest('fresh install: legacy jobs tables and indexes are absent while job_queue tables remain', async () => {
  await runMigrations();

  const tables = schemaObjectNames('table');
  const indexes = schemaObjectNames('index');

  for (const table of LEGACY_TABLES) {
    assertFalse(tables.has(table), `table ${table} should be dropped`);
  }
  for (const index of LEGACY_INDEXES) {
    assertFalse(indexes.has(index), `index ${index} should be dropped`);
  }

  assert(tables.has('job_queue'), 'job_queue should remain');
  assert(tables.has('job_run_history'), 'job_run_history should remain');
});

tempDbTest('upgrade drops populated legacy tables cleanly and preserves job_queue and job_run_history', async () => {
  await runMigrations(loadMigrations().filter((candidate) => candidate.version < 20261230));

  db.execute(
    `INSERT INTO jobs (id, name, description, schedule, enabled)
		 VALUES (1, 'legacy-job', 'Old scheduled job', '0 * * * *', 1)`
  );
  db.execute(
    `INSERT INTO job_runs (job_id, status, started_at, finished_at, duration_ms, output)
		 VALUES (1, 'skipped', '2026-01-01T00:00:00Z', '2026-01-01T00:00:01Z', 1000, 'nothing to do')`
  );
  db.execute(
    `INSERT INTO job_queue (id, job_type, status, run_at, payload, source)
		 VALUES (42, 'pcd.sync', 'queued', '2026-12-30T00:00:00Z', '{}', 'system')`
  );
  db.execute(
    `INSERT INTO job_run_history (id, queue_id, job_type, status, started_at, finished_at, duration_ms)
		 VALUES (7, 42, 'pcd.sync', 'success', '2026-12-30T00:00:00Z', '2026-12-30T00:00:02Z', 2000)`
  );

  await runMigrations();

  const tables = schemaObjectNames('table');
  const indexes = schemaObjectNames('index');
  for (const table of LEGACY_TABLES) {
    assertFalse(tables.has(table), `table ${table} should be dropped`);
  }
  for (const index of LEGACY_INDEXES) {
    assertFalse(indexes.has(index), `index ${index} should be dropped`);
  }

  assertEquals(db.queryFirst<{ integrity_check: string }>('PRAGMA integrity_check')?.integrity_check, 'ok');
  assertEquals(db.query('PRAGMA foreign_key_check'), []);

  assertEquals(db.query<{ id: number; job_type: string }>('SELECT id, job_type FROM job_queue'), [
    { id: 42, job_type: 'pcd.sync' },
  ]);
  assertEquals(
    db.query<{ id: number; queue_id: number; status: string }>('SELECT id, queue_id, status FROM job_run_history'),
    [{ id: 7, queue_id: 42, status: 'success' }]
  );
});

tempDbTest('down recreates legacy tables with post-035 schema and up drops them again', async () => {
  await runMigrations();

  await migrationRunner.down([dropLegacyJobsTablesMigration], 20261218);

  const tablesAfterDown = schemaObjectNames('table');
  const indexesAfterDown = schemaObjectNames('index');
  for (const table of LEGACY_TABLES) {
    assert(tablesAfterDown.has(table), `down should recreate ${table}`);
  }
  for (const index of LEGACY_INDEXES) {
    assert(indexesAfterDown.has(index), `down should recreate ${index}`);
  }

  // Verify the recreated post-035 schema accepts 'skipped' status and enforces FK to jobs.
  db.execute(`INSERT INTO jobs (id, name, schedule) VALUES (1, 'restored-job', '0 * * * *')`);
  db.execute(
    `INSERT INTO job_runs (job_id, status, started_at, finished_at, duration_ms)
		 VALUES (1, 'skipped', '2026-12-30T00:00:00Z', '2026-12-30T00:00:01Z', 500)`
  );
  assertEquals(db.queryFirst<{ status: string }>('SELECT status FROM job_runs WHERE job_id = 1')?.status, 'skipped');
  assertThrows(() => {
    db.execute(
      `INSERT INTO job_runs (job_id, status, started_at, finished_at, duration_ms)
			 VALUES (999, 'success', '2026-12-30T00:00:00Z', '2026-12-30T00:00:01Z', 500)`
    );
  });

  await runMigrations();

  const tablesAfterReUp = schemaObjectNames('table');
  const indexesAfterReUp = schemaObjectNames('index');
  for (const table of LEGACY_TABLES) {
    assertFalse(tablesAfterReUp.has(table), `re-up should drop ${table}`);
  }
  for (const index of LEGACY_INDEXES) {
    assertFalse(indexesAfterReUp.has(index), `re-up should drop ${index}`);
  }
});
