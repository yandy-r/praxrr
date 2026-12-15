import { assertEquals, assertExists, assertStringIncludes, assertThrows } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { jobRunHistoryQueries } from '#db/queries/jobRunHistory.ts';
import { notificationHistoryQueries } from '#db/queries/notificationHistory.ts';
import { renameRunsQueries } from '#db/queries/renameRuns.ts';
import { startupPullQueries } from '#db/queries/startupPull.ts';
import { upgradeRunsQueries } from '#db/queries/upgradeRuns.ts';
import { jobQueueRegistry } from '#jobs/queueRegistry.ts';
import type { JobHandler, JobQueueRecord } from '#jobs/queueTypes.ts';
import {
  DEFAULT_HISTORY_RETENTION,
  HISTORY_RETENTION_ENV,
  parseHistoryRetention,
  type HistoryRetentionConfig,
} from '#utils/config/historyRetention.ts';

// Side-effect import registers the 'history.cleanup' handler.
import '#jobs/handlers/historyCleanup.ts';

// DB bootstrap: point the db singleton at a scratch SQLite file under a fresh temp base path and
// run the full migration chain, then tear down. Mirrors the syncHistoryCleanup suite.
function migratedTest(name: string, fn: () => Promise<void> | void): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const originalRetention = config.historyRetention;
      const tempBasePath = `/tmp/praxrr-tests/history-cleanup-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });

      db.close();
      config.setBasePath(tempBasePath);

      try {
        await db.initialize();
        await runMigrations();
        await fn();
      } finally {
        setRetention(originalRetention);
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

/** Override the (readonly) env-derived retention limits for one test. */
function setRetention(retention: HistoryRetentionConfig): void {
  (config as { historyRetention: HistoryRetentionConfig }).historyRetention = retention;
}

function getHandler(): JobHandler {
  const handler = jobQueueRegistry.get('history.cleanup');
  assertExists(handler, 'history.cleanup handler should be registered');
  return handler;
}

function createCleanupJob(overrides: Partial<JobQueueRecord> = {}): JobQueueRecord {
  const now = new Date().toISOString();
  return {
    id: 1800,
    jobType: 'history.cleanup',
    status: 'running',
    runAt: now,
    payload: {},
    source: 'schedule',
    dedupeKey: 'history.cleanup',
    cooldownUntil: null,
    attempts: 1,
    startedAt: now,
    finishedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

/** Seed a queue row: with a dedupe key it is a recurring slot, without one a one-shot (manual) row. */
function seedQueueRow(dedupeKey: string | null): number {
  db.execute(
    `INSERT INTO job_queue (job_type, run_at, dedupe_key) VALUES ('backup.create', ?, ?)`,
    new Date().toISOString(),
    dedupeKey
  );
  return db.queryFirst<{ id: number }>('SELECT last_insert_rowid() AS id')!.id;
}

function insertJobRun(queueId: number | null, startedAt: string): void {
  db.execute(
    `INSERT INTO job_run_history (queue_id, job_type, status, started_at, finished_at, duration_ms)
		 VALUES (?, 'backup.create', 'success', ?, ?, 5)`,
    queueId,
    startedAt,
    startedAt
  );
}

function seedNotificationService(): string {
  const id = crypto.randomUUID();
  db.execute(
    `INSERT INTO notification_services (id, name, service_type, config, enabled_types)
		 VALUES (?, 'Test', 'discord', '{}', '[]')`,
    id
  );
  return id;
}

function insertNotification(serviceId: string, sentAt: string): void {
  db.execute(
    `INSERT INTO notification_history (service_id, notification_type, title, message, status, sent_at)
		 VALUES (?, 'job.backup.success', 'T', 'M', 'success', ?)`,
    serviceId,
    sentAt
  );
}

type HistoryTable =
  | 'job_run_history'
  | 'notification_history'
  | 'upgrade_runs'
  | 'rename_runs'
  | 'startup_pull_runs'
  | 'startup_pull_instance_outcomes';

function count(table: HistoryTable): number {
  return db.queryFirst<{ count: number }>(`SELECT COUNT(*) AS count FROM ${table}`)!.count;
}

function seedInstance(name: string): number {
  db.execute(
    `INSERT INTO arr_instances (name, type, url, api_key, api_key_fingerprint, enabled, source)
		 VALUES (?, 'radarr', 'http://localhost:7878', '', ?, 1, 'ui')`,
    name,
    `fingerprint-${name}`
  );
  return db.queryFirst<{ id: number }>('SELECT last_insert_rowid() AS id')!.id;
}

function insertUpgradeRun(instanceId: number, startedAt: string): void {
  db.execute(
    `INSERT INTO upgrade_runs (
			id, instance_id, started_at, completed_at, status, schedule, filter_mode, filter_name,
			library_total, library_fetch_ms, matched_count, after_cooldown, cooldown_hours,
			selection_method, selection_requested, selected_count, searches_triggered, successful, failed
		) VALUES (?, ?, ?, ?, 'success', 60, 'round_robin', 'F', 0, 0, 0, 0, 0, 'random', 0, 0, 0, 0, 0)`,
    crypto.randomUUID(),
    instanceId,
    startedAt,
    startedAt
  );
}

function insertRenameRun(instanceId: number, startedAt: string): void {
  db.execute(
    `INSERT INTO rename_runs (
			id, instance_id, started_at, completed_at, status, library_total, library_fetch_ms,
			after_ignore_tag, skipped_by_tag, files_needing_rename, files_renamed, folders_renamed,
			commands_triggered, commands_completed, commands_failed
		) VALUES (?, ?, ?, ?, 'success', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)`,
    crypto.randomUUID(),
    instanceId,
    startedAt,
    startedAt
  );
}

function insertStartupPullRun(startedAt: string, instanceId: number): string {
  const id = crypto.randomUUID();
  db.execute(`INSERT INTO startup_pull_runs (id, status, started_at) VALUES (?, 'success', ?)`, id, startedAt);
  db.execute(
    `INSERT INTO startup_pull_instance_outcomes (run_id, instance_id, instance_name, arr_type, status)
		 VALUES (?, ?, 'R', 'radarr', 'success')`,
    id,
    instanceId
  );
  return id;
}

const ANCIENT = '2000-01-01T00:00:00.000Z';
const ANCIENT_SQL = '2000-01-01 00:00:00';

function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

Deno.test('parseHistoryRetention uses defaults when unset or empty', () => {
  assertEquals(
    parseHistoryRetention(() => undefined),
    DEFAULT_HISTORY_RETENTION
  );
  assertEquals(
    parseHistoryRetention(() => '  '),
    DEFAULT_HISTORY_RETENTION
  );
});

Deno.test('parseHistoryRetention reads each variable and accepts 0 to disable a limit', () => {
  const env: Record<string, string> = {
    [HISTORY_RETENTION_ENV.jobRunDays]: '7',
    [HISTORY_RETENTION_ENV.jobRunMaxEntries]: '0',
    [HISTORY_RETENTION_ENV.notificationDays]: '0',
    [HISTORY_RETENTION_ENV.notificationMaxEntries]: ' 250 ',
  };
  assertEquals(
    parseHistoryRetention((name) => env[name]),
    {
      jobRuns: { days: 7, maxEntries: 0 },
      notifications: { days: 0, maxEntries: 250 },
    }
  );
});

Deno.test('parseHistoryRetention fails fast on malformed values', () => {
  for (const bad of ['-1', '1.5', 'abc', '99999999999999999999']) {
    assertThrows(
      () => parseHistoryRetention((name) => (name === HISTORY_RETENTION_ENV.jobRunDays ? bad : undefined)),
      Error,
      HISTORY_RETENTION_ENV.jobRunDays
    );
  }
});

Deno.test('history.cleanup handler is registered in the queue registry', () => {
  assertExists(jobQueueRegistry.get('history.cleanup'));
});

migratedTest('history.cleanup prunes aged job runs and notifications and reschedules when scheduled', async () => {
  setRetention(DEFAULT_HISTORY_RETENTION);
  const serviceId = seedNotificationService();
  insertJobRun(null, ANCIENT);
  insertJobRun(null, ANCIENT);
  insertJobRun(null, minutesAgo(1));
  insertNotification(serviceId, ANCIENT_SQL);
  insertNotification(serviceId, minutesAgo(1));

  const result = await getHandler()(createCleanupJob({ source: 'schedule' }));

  assertEquals(result.status, 'success');
  assertStringIncludes(result.output!, '2 (age)');
  assertStringIncludes(result.output!, 'notification history');
  assertExists(result.rescheduleAt, 'scheduled runs must reschedule to recur');
  assertEquals(count('job_run_history'), 1);
  assertEquals(count('notification_history'), 1);
});

migratedTest('history.cleanup prunes on a manual run but does NOT reschedule', async () => {
  setRetention(DEFAULT_HISTORY_RETENTION);
  insertJobRun(null, ANCIENT);

  const result = await getHandler()(createCleanupJob({ source: 'manual' }));

  assertEquals(result.status, 'success');
  assertEquals(result.rescheduleAt, undefined, 'manual runs must not reschedule');
  assertEquals(count('job_run_history'), 0);
});

migratedTest('history.cleanup returns skipped when there is nothing to prune', async () => {
  setRetention(DEFAULT_HISTORY_RETENTION);
  insertJobRun(null, minutesAgo(1));
  insertNotification(seedNotificationService(), minutesAgo(1));

  const result = await getHandler()(createCleanupJob({ source: 'schedule' }));

  assertEquals(result.status, 'skipped');
  assertStringIncludes(result.decision!, 'No history rows to prune');
  assertExists(result.rescheduleAt, 'a scheduled skip must still reschedule');
  assertEquals(count('job_run_history'), 1);
  assertEquals(count('notification_history'), 1);
});

migratedTest('history.cleanup caps each table to its newest rows', async () => {
  setRetention({ jobRuns: { days: 0, maxEntries: 2 }, notifications: { days: 0, maxEntries: 1 } });
  const serviceId = seedNotificationService();
  const stamps = [5, 4, 3, 2, 1].map(minutesAgo);
  for (const stamp of stamps) {
    insertJobRun(null, stamp);
    insertNotification(serviceId, stamp);
  }

  const result = await getHandler()(createCleanupJob());

  assertEquals(result.status, 'success');
  assertEquals(count('job_run_history'), 2);
  assertEquals(count('notification_history'), 1);
  // The newest rows survive.
  assertEquals(
    jobRunHistoryQueries.getRecent(5).map((run) => run.startedAt),
    [stamps[4], stamps[3]]
  );
  assertEquals(
    notificationHistoryQueries.getRecent(5).map((row) => row.sent_at),
    [stamps[4]]
  );
});

migratedTest('history.cleanup keeps the newest run of each recurring slot past both limits', async () => {
  setRetention({ jobRuns: { days: 1, maxEntries: 1 }, notifications: { days: 0, maxEntries: 0 } });
  const rareQueueId = seedQueueRow('backup.create');
  insertJobRun(rareQueueId, ANCIENT);
  insertJobRun(rareQueueId, '2000-02-01T00:00:00.000Z');
  // One-shot (manual) runs each own a queue row; they get no protection and age out normally.
  const oneShotIds = [seedQueueRow(null), seedQueueRow(null), seedQueueRow(null)];
  for (const id of oneShotIds) {
    insertJobRun(id, ANCIENT);
  }
  insertJobRun(null, minutesAgo(1));

  const result = await getHandler()(createCleanupJob());

  assertEquals(result.status, 'success');
  // The rare job's latest run survives age and cap pruning; its older run does not.
  const latest = jobRunHistoryQueries.getByQueueId(rareQueueId, 5);
  assertEquals(latest.length, 1);
  assertEquals(latest[0].startedAt, '2000-02-01T00:00:00.000Z');
  for (const id of oneShotIds) {
    assertEquals(jobRunHistoryQueries.getByQueueId(id, 5).length, 0);
  }
  assertEquals(count('job_run_history'), 2);
});

migratedTest('history.cleanup leaves every table alone when every limit is 0', async () => {
  setRetention({ jobRuns: { days: 0, maxEntries: 0 }, notifications: { days: 0, maxEntries: 0 } });
  insertJobRun(null, ANCIENT);
  insertNotification(seedNotificationService(), ANCIENT_SQL);
  const instanceId = seedInstance('Radarr');
  insertUpgradeRun(instanceId, ANCIENT);
  insertUpgradeRun(instanceId, ANCIENT);
  insertRenameRun(instanceId, ANCIENT);
  insertRenameRun(instanceId, ANCIENT);
  insertStartupPullRun(ANCIENT, instanceId);
  insertStartupPullRun(ANCIENT, instanceId);

  const result = await getHandler()(createCleanupJob());

  assertEquals(result.status, 'skipped');
  assertEquals(count('job_run_history'), 1);
  assertEquals(count('notification_history'), 1);
  assertEquals(count('upgrade_runs'), 2);
  assertEquals(count('rename_runs'), 2);
  assertEquals(count('startup_pull_runs'), 2);
});

migratedTest(
  'history.cleanup prunes aged upgrade, rename and startup pull runs but keeps the newest of each',
  async () => {
    setRetention({ jobRuns: { days: 90, maxEntries: 0 }, notifications: { days: 0, maxEntries: 0 } });
    const busy = seedInstance('Busy');
    const idle = seedInstance('Idle');
    const recent = minutesAgo(1);
    for (const insertRun of [insertUpgradeRun, insertRenameRun]) {
      insertRun(busy, ANCIENT);
      insertRun(busy, recent);
      // An instance that has not run in years still keeps its last run.
      insertRun(idle, ANCIENT);
      insertRun(idle, '2000-02-01T00:00:00.000Z');
    }
    insertStartupPullRun(ANCIENT, busy);
    const latestPull = insertStartupPullRun('2000-02-01T00:00:00.000Z', busy);

    const result = await getHandler()(createCleanupJob());

    assertEquals(result.status, 'success');
    assertStringIncludes(result.output!, '2 (age) + 0 (cap) upgrade run row(s)');
    assertStringIncludes(result.output!, '2 (age) + 0 (cap) rename run row(s)');
    assertStringIncludes(result.output!, '1 (age) + 0 (cap) startup pull run row(s)');
    assertEquals(
      upgradeRunsQueries.getByInstanceId(busy).map((run) => run.startedAt),
      [recent]
    );
    assertEquals(
      upgradeRunsQueries.getByInstanceId(idle).map((run) => run.startedAt),
      ['2000-02-01T00:00:00.000Z']
    );
    assertEquals(
      renameRunsQueries.getByInstanceId(idle).map((run) => run.startedAt),
      ['2000-02-01T00:00:00.000Z']
    );
    assertEquals(count('rename_runs'), 2);
    assertEquals(startupPullQueries.getLatest()?.id, latestPull);
    assertEquals(count('startup_pull_runs'), 1);
    // Deleting a startup pull run cascades to its per-instance outcomes.
    assertEquals(count('startup_pull_instance_outcomes'), 1);
  }
);

migratedTest('history.cleanup caps the run tables to their newest rows', async () => {
  setRetention({ jobRuns: { days: 0, maxEntries: 2 }, notifications: { days: 0, maxEntries: 0 } });
  const busy = seedInstance('Busy');
  const idle = seedInstance('Idle');
  insertUpgradeRun(idle, ANCIENT);
  const stamps = [4, 3, 2, 1].map(minutesAgo);
  for (const stamp of stamps) {
    insertUpgradeRun(busy, stamp);
    insertStartupPullRun(stamp, busy);
  }

  const result = await getHandler()(createCleanupJob());

  assertEquals(result.status, 'success');
  // The newest two survive, plus the idle instance's only run.
  assertEquals(
    upgradeRunsQueries.getByInstanceId(busy).map((run) => run.startedAt),
    [stamps[3], stamps[2]]
  );
  assertEquals(upgradeRunsQueries.getByInstanceId(idle).length, 1);
  assertEquals(
    startupPullQueries.getRecent(10).map((run) => run.startedAt),
    [stamps[3], stamps[2]]
  );
  assertEquals(count('startup_pull_instance_outcomes'), 2);
});
