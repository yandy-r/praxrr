import { assert, assertEquals, assertFalse } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { loadMigrations, runMigrations } from '#db/migrations.ts';
import {
  migration as scrubMigration,
  SCRUBBED_GOAL_APPLY_FAILURE_REASON,
} from '#db/migrations/20261214_scrub_goal_apply_journal_failure_reasons.ts';
import { GOAL_APPLY_FAILED_MESSAGE } from '#lib/server/goals/applyStatus.ts';

const VERSION = 20261214;
const SECRET = 'sk-live-0123456789abcdef0123456789abcdef';
const RAW_REASON = `SqliteError: no such table at /config/praxrr.db (token=${SECRET}, Authorization: Bearer ${SECRET})`;
const GUARD_REASON = 'Write rejected by the value-guard gate: upstream changed custom_format_score';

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
      const tempBasePath = `/tmp/praxrr-tests/scrub-goal-apply-journal-${crypto.randomUUID()}`;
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

function seedJournalRow(status: 'pending' | 'succeeded' | 'failed', failureReason: string | null): number {
  db.execute(
    `INSERT INTO quality_goal_apply_journal
       (database_id, profile_name, arr_type, preset_id, weights_json, engine_version, intent_fingerprint,
        status, failure_stage, failure_reason, started_at)
     VALUES (1, 'HD', 'radarr', 'balanced', '{}', '1', 'fp', ?, ?, ?, '2026-11-01T00:00:00.000Z')`,
    status,
    status === 'failed' ? 'scoring' : null,
    failureReason
  );
  const row = db.queryFirst<{ id: number }>('SELECT MAX(id) AS id FROM quality_goal_apply_journal');
  assert(row);
  return row.id;
}

function reasonOf(id: number): string | null {
  const row = db.queryFirst<{ failure_reason: string | null }>(
    'SELECT failure_reason FROM quality_goal_apply_journal WHERE id = ?',
    id
  );
  assert(row);
  return row.failure_reason;
}

Deno.test('migration 20261214 is registered', () => {
  const migrations = loadMigrations();
  assertEquals(scrubMigration.version, VERSION);
  assert(migrations.some((candidate) => candidate.version === VERSION));
});

Deno.test('the frozen scrub text matches the runtime fixed failure message', () => {
  assertEquals(SCRUBBED_GOAL_APPLY_FAILURE_REASON, GOAL_APPLY_FAILED_MESSAGE);
});

tempDbTest('upgrade scrubs raw failure text but keeps value-guard conflicts and other rows', async () => {
  await runMigrations(loadMigrations().filter((candidate) => candidate.version < VERSION));
  db.execute(
    "INSERT INTO database_instances (id, uuid, name, repository_url, local_path) VALUES (1, 'u-1', 'db', 'https://example.invalid/db', '/tmp/db')"
  );

  const raw = seedJournalRow('failed', RAW_REASON);
  const guard = seedJournalRow('failed', GUARD_REASON);
  const alreadySafe = seedJournalRow('failed', GOAL_APPLY_FAILED_MESSAGE);
  const noReason = seedJournalRow('failed', null);
  const pending = seedJournalRow('pending', null);
  const succeeded = seedJournalRow('succeeded', null);

  await runMigrations();

  assertEquals(reasonOf(raw), GOAL_APPLY_FAILED_MESSAGE);
  assertEquals(reasonOf(guard), GUARD_REASON);
  assertEquals(reasonOf(alreadySafe), GOAL_APPLY_FAILED_MESSAGE);
  assertEquals(reasonOf(noReason), null);
  assertEquals(reasonOf(pending), null);
  assertEquals(reasonOf(succeeded), null);

  const leaked = db.queryFirst<{ n: number }>(
    'SELECT COUNT(*) AS n FROM quality_goal_apply_journal WHERE failure_reason LIKE ?',
    `%${SECRET}%`
  );
  assertEquals(leaked?.n, 0);
  assertFalse((reasonOf(raw) ?? '').includes(SECRET));
});

tempDbTest('fresh install runs the scrub on an empty journal', async () => {
  await runMigrations();
  const row = db.queryFirst<{ n: number }>('SELECT COUNT(*) AS n FROM quality_goal_apply_journal');
  assertEquals(row?.n, 0);
});
