// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SvelteKit app ambient types for route tests
/// <reference path="../../app.d.ts" />

import { assert, assertEquals, assertExists, assertStringIncludes } from '@std/assert';
import { db } from '#db/db.ts';
import { dbMaintenanceSettingsQueries } from '#db/queries/dbMaintenanceSettings.ts';
import { jobQueueQueries } from '#db/queries/jobQueue.ts';
import { parsedReleaseCacheQueries } from '#db/queries/parsedReleaseCache.ts';
import { getPatternMatchCacheNamespace, patternMatchCacheQueries } from '#db/queries/patternMatchCache.ts';
import { pcdOpHistoryQueries, type PcdOpHistoryStatus } from '#db/queries/pcdOpHistory.ts';
import { pcdSnapshotQueries } from '#db/queries/pcdSnapshots.ts';
import { getStorageStats } from '#db/storage.ts';
import { jobDispatcher } from '#jobs/dispatcher.ts';
import { runDbMaintenance } from '#jobs/logic/dbMaintenance.ts';
import { jobQueueRegistry } from '#jobs/queueRegistry.ts';
import type { JobQueueRecord } from '#jobs/queueTypes.ts';
import { scheduleDbMaintenance } from '#jobs/schedule.ts';
import { withDatabaseOverrideLock } from '#pcd/core/databaseLock.ts';
import * as regularExpressions from '#pcd/entities/regularExpressions/index.ts';
import { compile } from '#pcd/index.ts';
import { selectPrunableOpIds, type OpLink } from '#pcd/ops/pruneOps.ts';
import { undoLastAction } from '#pcd/overrides/index.ts';
import { computePublishedOpIds, computeStateHash } from '#pcd/snapshots/fingerprint.ts';
import { verifySnapshot } from '#pcd/snapshots/reconstruct.ts';
import { restore } from '#pcd/snapshots/rollback/restore.ts';
import { actions, load } from '../../routes/settings/general/+page.server.ts';
import { cleanupOldCacheEntries, clearParserVersionCache, getParserVersion } from '#arr/parser/client.ts';
import {
  BASE_REGEX_NAME,
  overridesTest,
  UNTOUCHED_REGEX_NAME,
  type PcdFixture,
} from '../pcd/overrides/overridesTestHelpers.ts';
import { createTestDatabase, insertOp, migratedTest } from '../pcd/snapshots/rollbackTestHelpers.ts';

import '#jobs/handlers/dbMaintenance.ts';

// Keep non-parser maintenance tests hermetic even if a local parser or other service uses port 5000.
function unusedLocalPort(): number {
  const listener = Deno.listen({ hostname: '127.0.0.1', port: 0 });
  const { port } = listener.addr as Deno.NetAddr;
  listener.close();
  return port;
}
Deno.env.set('PARSER_HOST', '127.0.0.1');
Deno.env.set('PARSER_PORT', String(unusedLocalPort()));
clearParserVersionCache();

type OpState = NonNullable<Parameters<typeof insertOp>[0]['state']>;

/** `datetime('now', modifier)` in the stored CURRENT_TIMESTAMP format. */
function daysAgo(days: number): string {
  return db.queryFirst<{ at: string }>(`SELECT datetime('now', '-' || ? || ' days') AS at`, days)!.at;
}

function insertAgedOp(
  databaseId: number,
  id: number,
  state: OpState,
  ageDays: number,
  options: { origin?: 'base' | 'user'; supersededByOpId?: number } = {}
): void {
  insertOp({ id, databaseId, state, ...options });
  db.execute('UPDATE pcd_ops SET updated_at = ? WHERE id = ?', daysAgo(ageDays), id);
}

function insertHistory(
  databaseId: number,
  opId: number,
  status: PcdOpHistoryStatus,
  ageDays: number,
  failure: { conflictReason?: string; error?: string } = {}
): number {
  const id = pcdOpHistoryQueries.create({ opId, databaseId, batchId: 'test', status, ...failure });
  db.execute('UPDATE pcd_op_history SET applied_at = ? WHERE id = ?', daysAgo(ageDays), id);
  return id;
}

function createSnapshot(databaseId: number, publishedOpIds: number[] | null, ageDays: number, hash?: string | null) {
  const snapshot = pcdSnapshotQueries.create({
    databaseId,
    type: 'manual',
    trigger: 'manual',
    opsSequenceMaxId: 0,
    opsCountBase: 0,
    opsCountUser: 0,
    cacheStateHash: hash ?? null,
    publishedOpIds,
  });
  db.execute('UPDATE pcd_snapshots SET created_at = ? WHERE id = ?', daysAgo(ageDays), snapshot.id);
  return snapshot;
}

function opIds(databaseId: number): number[] {
  return db
    .query<{ id: number }>('SELECT id FROM pcd_ops WHERE database_id = ? ORDER BY id', databaseId)
    .map((row) => row.id);
}

function historyIds(opId: number): number[] {
  return pcdOpHistoryQueries
    .listByOp(opId)
    .map((row) => row.id)
    .sort((a, b) => a - b);
}

function runHandler(source: 'schedule' | 'manual') {
  const handler = jobQueueRegistry.get('db.maintenance');
  assertExists(handler);
  return handler({ id: 1, jobType: 'db.maintenance', payload: {}, source } as JobQueueRecord);
}

// ── History retention ──

migratedTest('history: keeps recent rows, the newest row per op, and every conflict and error', async () => {
  const databaseId = createTestDatabase();
  insertOp({ id: 1, databaseId });
  insertOp({ id: 2, databaseId });

  insertHistory(databaseId, 1, 'applied', 90);
  const conflict = insertHistory(databaseId, 1, 'conflicted', 80);
  const pending = insertHistory(databaseId, 1, 'conflicted_pending', 79);
  const error = insertHistory(databaseId, 1, 'error', 78);
  insertHistory(databaseId, 1, 'skipped', 70);
  const recent = insertHistory(databaseId, 1, 'applied', 5);
  const newest = insertHistory(databaseId, 1, 'applied', 1);

  insertHistory(databaseId, 2, 'applied', 60);
  const onlyOldNewest = insertHistory(databaseId, 2, 'applied', 50);

  const result = await runDbMaintenance();

  assertEquals(result.historyRowsDeleted, 3);
  assertEquals(historyIds(1), [conflict, pending, error, recent, newest]);
  assertEquals(historyIds(2), [onlyOldNewest]);
});

migratedTest('history: keeps only the newest of each repeated old conflict and error', async () => {
  const databaseId = createTestDatabase();
  insertOp({ id: 1, databaseId });
  insertOp({ id: 2, databaseId });
  const guard = { conflictReason: 'guard_mismatch' };
  const missing = { conflictReason: 'missing_target' };
  const boom = { error: 'boom' };

  insertHistory(databaseId, 1, 'conflicted', 90, guard);
  insertHistory(databaseId, 1, 'conflicted', 85, guard);
  insertHistory(databaseId, 1, 'conflicted', 80, guard);
  const otherReason = insertHistory(databaseId, 1, 'conflicted', 75, missing);
  const pendingSameReason = insertHistory(databaseId, 1, 'conflicted_pending', 74, guard);
  insertHistory(databaseId, 1, 'error', 70, boom);
  const lastOldError = insertHistory(databaseId, 1, 'error', 65, boom);
  insertHistory(databaseId, 1, 'conflicted', 60, guard);
  const recentGuard = insertHistory(databaseId, 1, 'conflicted', 5, guard);
  const newestGuard = insertHistory(databaseId, 1, 'conflicted', 1, guard);

  // A repeat is only an older row of the same op.
  const otherOp = insertHistory(databaseId, 2, 'conflicted', 90, guard);

  const result = await runDbMaintenance();

  assertEquals(result.historyRowsDeleted, 5);
  assertEquals(historyIds(1), [otherReason, pendingSameReason, lastOldError, recentGuard, newestGuard]);
  assertEquals(historyIds(2), [otherOp]);
});

migratedTest('history: an unresolved conflict does not grow past the retention window', async () => {
  const databaseId = createTestDatabase();
  insertOp({ id: 1, databaseId });
  // Half-day offsets keep every row clear of the window edge.
  for (let age = 120; age >= 1; age--) {
    insertHistory(databaseId, 1, 'conflicted', age - 0.5, { conflictReason: 'guard_mismatch' });
  }

  await runDbMaintenance();
  const kept = historyIds(1).length;
  assertEquals(kept, 30, 'the rows inside the 30-day window');

  // One more day and one more compile.
  db.execute(`UPDATE pcd_op_history SET applied_at = datetime(applied_at, '-1 days')`);
  insertHistory(databaseId, 1, 'conflicted', 0.5, { conflictReason: 'guard_mismatch' });
  await runDbMaintenance();
  assertEquals(historyIds(1).length, kept);
});

migratedTest('history: rows stay bounded across many compiles, over several delete batches', async () => {
  const databaseId = createTestDatabase();
  insertOp({ id: 1, databaseId });
  db.execute(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 4500)
		 INSERT INTO pcd_op_history (op_id, database_id, batch_id, status, applied_at)
		 SELECT 1, ?, 'bulk', 'applied', ? FROM n`,
    databaseId,
    daysAgo(60)
  );

  assertEquals((await runDbMaintenance()).historyRowsDeleted, 4499);
  assertEquals(historyIds(1).length, 1);
});

// ── Op pruning ──

migratedTest('ops: prunes only old dropped and superseded ops, and is idempotent', async () => {
  const databaseId = createTestDatabase();
  insertAgedOp(databaseId, 1, 'published', 90);
  insertAgedOp(databaseId, 2, 'draft', 90, { origin: 'base' });
  insertAgedOp(databaseId, 3, 'orphaned', 90, { origin: 'base' });
  insertAgedOp(databaseId, 4, 'dropped', 90);
  insertAgedOp(databaseId, 5, 'superseded', 90);
  insertAgedOp(databaseId, 6, 'dropped', 5);
  insertHistory(databaseId, 4, 'dropped', 90);

  const first = await runDbMaintenance();
  assertEquals(first.opsDeleted, 2);
  assertEquals(opIds(databaseId), [1, 2, 3, 6]);
  assertEquals(historyIds(4), [], 'history goes with its op');

  const second = await runDbMaintenance();
  assertEquals([second.opsDeleted, second.historyRowsDeleted], [0, 0]);
  assertEquals(opIds(databaseId), [1, 2, 3, 6]);
});

migratedTest('ops: keeps manifest ops and anything changed since the oldest restorable snapshot', async () => {
  const databaseId = createTestDatabase();
  insertAgedOp(databaseId, 1, 'dropped', 90);
  insertAgedOp(databaseId, 2, 'dropped', 90);
  insertAgedOp(databaseId, 3, 'dropped', 45);
  createSnapshot(databaseId, [2], 60);
  // A legacy snapshot has no manifest and cannot be restored, so it must not hold pruning back.
  createSnapshot(databaseId, null, 200);

  await runDbMaintenance();
  assertEquals(opIds(databaseId), [2, 3]);
});

migratedTest('ops: waits for the database writer lock', async () => {
  const databaseId = createTestDatabase();
  insertAgedOp(databaseId, 1, 'dropped', 90);

  let release!: () => void;
  const held = withDatabaseOverrideLock(databaseId, () => new Promise<void>((resolve) => (release = resolve)));
  const run = runDbMaintenance();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assertEquals(opIds(databaseId), [1], 'nothing is pruned while another writer holds the lock');

  release();
  await held;
  assertEquals((await run).opsDeleted, 1);
});

Deno.test('selectPrunableOpIds: keeps whole undo chains and op link targets', () => {
  const link = (id: number, supersededByOpId: number | null, origin: 'base' | 'user' = 'user'): OpLink => ({
    id,
    origin,
    supersededByOpId,
  });

  // 1 -> 2 -> 3, where 3 is still published: undo can walk all the way back.
  assertEquals(selectPrunableOpIds([link(1, 2), link(2, 3), link(3, null)], new Set([1, 2])), []);
  // The same chain ending in a dropped op goes as a whole.
  assertEquals(selectPrunableOpIds([link(1, 2), link(2, 3), link(3, null)], new Set([1, 2, 3])), [1, 2, 3]);
  // A kept op's replacement stays, or the foreign key would break.
  assertEquals(selectPrunableOpIds([link(1, 2), link(2, null)], new Set([2])), []);
  // Exported base drafts have no undo, so the published export op does not hold them.
  assertEquals(selectPrunableOpIds([link(1, 2, 'base'), link(2, null, 'base')], new Set([1])), [1]);
});

// ── Features that read ops and history ──

async function editRegex(fixture: PcdFixture, description: string): Promise<void> {
  await fixture.writeUserEdit(async (cache, databaseId) => {
    const current = (await regularExpressions.list(cache)).find((row) => row.name === BASE_REGEX_NAME);
    assertExists(current);
    return regularExpressions.update({
      databaseId,
      cache,
      layer: 'user',
      current,
      input: { ...current, tags: [], description, regex101Id: current.regex101_id },
    });
  });
}

/** Deleting an entity supersedes the user edits made to it. */
async function deleteRegex(fixture: PcdFixture): Promise<void> {
  await fixture.writeUserEdit(async (cache, databaseId) => {
    const current = (await regularExpressions.list(cache)).find((row) => row.name === BASE_REGEX_NAME);
    assertExists(current);
    return regularExpressions.remove({ databaseId, cache, layer: 'user', current });
  });
}

function supersededCount(): number {
  return db.query("SELECT id FROM pcd_ops WHERE state = 'superseded'").length;
}

async function regexDescription(fixture: PcdFixture): Promise<string | null | undefined> {
  return (await regularExpressions.list(fixture.cache())).find((row) => row.name === BASE_REGEX_NAME)?.description;
}

function ageEverything(days: number): void {
  db.execute(`UPDATE pcd_ops SET updated_at = datetime(updated_at, '-' || ? || ' days')`, days);
  db.execute(`UPDATE pcd_op_history SET applied_at = datetime(applied_at, '-' || ? || ' days')`, days);
}

overridesTest('undo still restores an old superseded edit after maintenance', async (fixture) => {
  await editRegex(fixture, 'first');
  await compile(fixture.pcdPath, fixture.databaseId);
  await compile(fixture.pcdPath, fixture.databaseId);
  await deleteRegex(fixture);
  assertEquals(supersededCount(), 1);
  ageEverything(60);

  const result = await runDbMaintenance();
  assert(result.historyRowsDeleted > 0);

  await undoLastAction({ databaseId: fixture.databaseId });
  assertEquals(await regexDescription(fixture), 'first');
});

overridesTest('conflict views and snapshot restore work after maintenance', async (fixture) => {
  const { databaseId, pcdPath } = fixture;
  db.execute("UPDATE database_instances SET conflict_strategy = 'ask' WHERE id = ?", databaseId);
  await editRegex(fixture, 'in snapshot');
  const conflictedId = fixture.insertUserOp({
    sql: `UPDATE regular_expressions SET pattern = 'x' WHERE name = '${UNTOUCHED_REGEX_NAME}' AND pattern = 'gone';`,
    metadata: { operation: 'update', entity: 'regular_expression', name: UNTOUCHED_REGEX_NAME },
  });
  await compile(pcdPath, databaseId);
  await compile(pcdPath, databaseId);
  const conflicts = () => pcdOpHistoryQueries.listLatestConflictsByDatabase(databaseId).map((row) => row.op.id);
  assertEquals(conflicts(), [conflictedId]);

  const snapshot = createSnapshot(databaseId, computePublishedOpIds(databaseId), 0, await computeStateHash(databaseId));
  await deleteRegex(fixture);
  assertEquals(supersededCount(), 1);
  ageEverything(60);
  // Cut the undo link and make the snapshot newer, so only the manifest protects the superseded edit.
  db.execute("UPDATE pcd_ops SET superseded_by_op_id = NULL WHERE state = 'superseded'");
  db.execute('UPDATE pcd_snapshots SET created_at = ? WHERE id = ?', daysAgo(1), snapshot.id);
  insertAgedOp(databaseId, 9000, 'dropped', 90);

  const result = await runDbMaintenance();
  assertEquals(result.opsDeleted, 1);
  assert(result.historyRowsDeleted > 0);

  assertEquals(conflicts(), [conflictedId]);
  assertEquals(pcdOpHistoryQueries.countLatestConflictsByDatabase().get(databaseId), 1);
  assertEquals((await verifySnapshot(snapshot)).reconstructable, true);

  const restored = await restore(snapshot.id, (await computeStateHash(databaseId)) ?? '');
  assertEquals(restored.postVerified, true);
  assertEquals(await regexDescription(fixture), 'in snapshot');
});

// ── Storage ──

migratedTest('vacuum: off by default, then shrinks the file, then is not needed', async () => {
  const databaseId = createTestDatabase();
  for (let id = 1; id <= 200; id++) {
    insertOp({ id, databaseId, state: 'dropped', sql: 'x'.repeat(20_000) });
  }
  db.execute('UPDATE pcd_ops SET updated_at = ?', daysAgo(90));

  const off = await runDbMaintenance();
  assertEquals(off.vacuum, 'disabled');
  // Only the stored run result is written after the checkpoint empties the log.
  assert(getStorageStats().walBytes < 10_000);
  assert(getStorageStats().freeBytes > 0);

  dbMaintenanceSettingsQueries.update({ enabled: true, retentionDays: 30, vacuumEnabled: true });
  const on = await runDbMaintenance();
  assertEquals(on.vacuum, 'completed');
  assert(on.sizeBytesAfter < on.sizeBytesBefore);
  assertEquals(getStorageStats().freeBytes, 0);

  assertEquals((await runDbMaintenance()).vacuum, 'not_needed');
});

// ── Job and settings ──

migratedTest('handler: stores the result and only scheduled runs reschedule, at 03:00', async () => {
  assertEquals(dbMaintenanceSettingsQueries.get().lastRun, null);

  const scheduled = await runHandler('schedule');
  assertEquals(scheduled.status, 'success');
  assertExists(scheduled.rescheduleAt);
  assertEquals(new Date(scheduled.rescheduleAt).getHours(), 3);
  assertEquals(dbMaintenanceSettingsQueries.get().lastRun?.status, 'success');

  assertEquals((await runHandler('manual')).rescheduleAt, undefined);
});

migratedTest('handler: a failure is recorded and the next run stays scheduled', async () => {
  createTestDatabase();
  db.exec('ALTER TABLE pcd_op_history RENAME TO pcd_op_history_gone');

  const result = await runHandler('schedule');
  assertEquals(result.status, 'failure');
  assertExists(result.rescheduleAt);
  const lastRun = dbMaintenanceSettingsQueries.get().lastRun;
  assertEquals([lastRun?.status, lastRun?.vacuum], ['failure', null]);
});

migratedTest('settings: the page load shows sizes, row counts and the last run', async () => {
  const databaseId = createTestDatabase();
  insertOp({ id: 1, databaseId });
  insertHistory(databaseId, 1, 'applied', 1);
  assertEquals(load().dbMaintenance.settings.lastRun, null);

  const run = await runDbMaintenance();
  const { settings, storage } = load().dbMaintenance;
  assertEquals(settings.lastRun, run);
  assert(storage.databaseBytes > 0);
  assertEquals(storage.tables, [
    { name: 'pcd_op_history', rows: 1 },
    { name: 'pcd_ops', rows: 1 },
  ]);
});

migratedTest('settings: saving validates, persists and (un)schedules the job', async () => {
  const originalNotify = jobDispatcher.notifyJobEnqueued;
  jobDispatcher.notifyJobEnqueued = () => {};
  const save = (fields: Record<string, string>) => {
    const body = new FormData();
    for (const [key, value] of Object.entries(fields)) body.set(key, value);
    const request = new Request('http://localhost/settings/general', { method: 'POST', body });
    return actions.updateDbMaintenance({ request } as unknown as Parameters<typeof actions.updateDbMaintenance>[0]);
  };

  try {
    scheduleDbMaintenance();
    for (const retention_days of ['', '0', '366', '1.5', 'abc']) {
      const rejected = (await save({ retention_days, enabled: 'on' })) as { status?: number };
      assertEquals(rejected.status, 400, `"${retention_days}" must be rejected`);
    }
    assertEquals(dbMaintenanceSettingsQueries.get().retentionDays, 30);

    assertEquals(await save({ retention_days: '14', vacuum_enabled: 'on' }), { success: true });
    const { enabled, retentionDays, vacuumEnabled } = dbMaintenanceSettingsQueries.get();
    assertEquals({ enabled, retentionDays, vacuumEnabled }, { enabled: false, retentionDays: 14, vacuumEnabled: true });
    assertEquals(jobQueueQueries.getByDedupeKey('db.maintenance')?.status, 'cancelled');
    assertEquals((await runHandler('schedule')).status, 'cancelled');

    await save({ retention_days: '14', enabled: 'on' });
    assertEquals(jobQueueQueries.getByDedupeKey('db.maintenance')?.status, 'queued');
  } finally {
    jobDispatcher.notifyJobEnqueued = originalNotify;
    jobDispatcher.stop();
  }
});

// ── Parser cache eviction ──

async function withParserHealthStub(
  handler: (request: Request) => Response | Promise<Response>,
  fn: () => Promise<void>
): Promise<void> {
  const originalHost = Deno.env.get('PARSER_HOST');
  const originalPort = Deno.env.get('PARSER_PORT');
  const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen() {}, handler });
  const port = (server.addr as Deno.NetAddr).port;

  Deno.env.set('PARSER_HOST', '127.0.0.1');
  Deno.env.set('PARSER_PORT', String(port));
  clearParserVersionCache();

  try {
    await fn();
  } finally {
    clearParserVersionCache();
    if (originalHost === undefined) Deno.env.delete('PARSER_HOST');
    else Deno.env.set('PARSER_HOST', originalHost);
    if (originalPort === undefined) Deno.env.delete('PARSER_PORT');
    else Deno.env.set('PARSER_PORT', originalPort);
    await server.shutdown();
  }
}

function seedPatternCacheEntry(title: string, patternsHash: string, matchResults: string): void {
  patternMatchCacheQueries.setBatch([{ title, matchResults }], patternsHash);
}

function getParsedReleaseCacheStats(): { total: number; byVersion: Record<string, number> } {
  const total = db.queryFirst<{ count: number }>('SELECT COUNT(*) as count FROM parsed_release_cache')?.count ?? 0;
  const rows = db.query<{ parser_version: string; count: number }>(
    'SELECT parser_version, COUNT(*) as count FROM parsed_release_cache GROUP BY parser_version'
  );
  const byVersion: Record<string, number> = {};
  for (const row of rows) {
    byVersion[row.parser_version] = row.count;
  }
  return { total, byVersion };
}

function getPatternMatchCacheStats(): { total: number; byHash: Record<string, number> } {
  const total = db.queryFirst<{ count: number }>('SELECT COUNT(*) as count FROM pattern_match_cache')?.count ?? 0;
  const rows = db.query<{ patterns_hash: string; count: number }>(
    'SELECT patterns_hash, COUNT(*) as count FROM pattern_match_cache GROUP BY patterns_hash'
  );
  const byHash: Record<string, number> = {};
  for (const row of rows) {
    byHash[row.patterns_hash] = row.count;
  }
  return { total, byHash };
}

migratedTest(
  'parser cache: evicts old parser versions and aged pattern hashes, preserving current entries',
  async () => {
    const currentVersion = '2.1.0+go_build%1';
    const oldVersion = '2.0.0-go.1';
    const caseVariantVersion = '2.1.0+GO_build%1';

    const currentNsFresh = getPatternMatchCacheNamespace(currentVersion, 'hash-fresh');
    const currentNsAged = getPatternMatchCacheNamespace(currentVersion, 'hash-stale');
    const oldNs = getPatternMatchCacheNamespace(oldVersion, 'hash-old');
    const caseVariantNs = getPatternMatchCacheNamespace(caseVariantVersion, 'hash-case');
    const legacyUnprefixedNs = 'deadbeefcafebabe';

    parsedReleaseCacheQueries.set('Current.Movie:movie', currentVersion, '{"ok":true}');
    parsedReleaseCacheQueries.set('Old.Movie:movie', oldVersion, '{"ok":true}');

    seedPatternCacheEntry('Fresh.Title', currentNsFresh, '{"a":true}');
    seedPatternCacheEntry('Aged.Title', currentNsAged, '{"a":true}');
    seedPatternCacheEntry('OldVersion.Title', oldNs, '{"a":true}');
    seedPatternCacheEntry('CaseVariant.Title', caseVariantNs, '{"a":true}');
    seedPatternCacheEntry('Legacy.Title', legacyUnprefixedNs, '{"a":true}');
    db.execute(
      'UPDATE pattern_match_cache SET created_at = ? WHERE title = ? AND patterns_hash = ?',
      daysAgo(45),
      'Aged.Title',
      currentNsAged
    );

    await withParserHealthStub(
      () => Response.json({ status: 'ok', version: currentVersion }),
      async () => {
        const first = await runDbMaintenance();
        assertEquals(first.parserCacheRowsDeleted, 5);
        assertEquals(getParsedReleaseCacheStats(), { total: 1, byVersion: { [currentVersion]: 1 } });
        assertEquals(getPatternMatchCacheStats(), { total: 1, byHash: { [currentNsFresh]: 1 } });

        // Idempotent on repeat run.
        const second = await runDbMaintenance();
        assertEquals(second.parserCacheRowsDeleted, 0);
        assertEquals(getParsedReleaseCacheStats().total, 1);
        assertEquals(getPatternMatchCacheStats().total, 1);
      }
    );
  }
);

migratedTest('parser cache: skips eviction when the parser is unavailable', async () => {
  const version = '2.0.0-go.1';
  const ns = getPatternMatchCacheNamespace(version, 'hash-aged');

  parsedReleaseCacheQueries.set('Old.Movie:movie', version, '{"ok":true}');
  seedPatternCacheEntry('Aged.Title', ns, '{"a":true}');
  db.execute('UPDATE pattern_match_cache SET created_at = ?', daysAgo(90));

  let available = true;
  await withParserHealthStub(
    () => (available ? Response.json({ status: 'ok', version: '2.1.0-go.1' }) : new Response('down', { status: 503 })),
    async () => {
      // Prime the in-memory cached version, then take the parser down: maintenance must not
      // trust the stale cached version to evict either cache table.
      assertEquals(await getParserVersion(), '2.1.0-go.1');
      available = false;

      const result = await runDbMaintenance();
      assertEquals(result.status, 'success');
      assertEquals(result.parserCacheRowsDeleted, 0);
      assertEquals(getParsedReleaseCacheStats().total, 1);
      assertEquals(getPatternMatchCacheStats().total, 1);
    }
  );
});

migratedTest(
  'parser cache: honors maintenance retentionDays for pattern age cap and reports count in job output',
  async () => {
    const version = '2.2.0-go.1';
    const freshNs = getPatternMatchCacheNamespace(version, 'hash-3d');
    const staleNs = getPatternMatchCacheNamespace(version, 'hash-10d');

    dbMaintenanceSettingsQueries.update({ enabled: true, retentionDays: 7, vacuumEnabled: false });
    seedPatternCacheEntry('Recent.Title', freshNs, '{"a":true}');
    seedPatternCacheEntry('Stale.Title', staleNs, '{"a":false}');
    db.execute('UPDATE pattern_match_cache SET created_at = ? WHERE title = ?', daysAgo(3), 'Recent.Title');
    db.execute('UPDATE pattern_match_cache SET created_at = ? WHERE title = ?', daysAgo(10), 'Stale.Title');

    await withParserHealthStub(
      () => Response.json({ status: 'ok', version }),
      async () => {
        const outcome = await runHandler('manual');
        assertEquals(outcome.status, 'success');
        assertStringIncludes(outcome.output ?? '', '1 parser cache row(s)');
        assertEquals(getPatternMatchCacheStats(), { total: 1, byHash: { [freshNs]: 1 } });
      }
    );
  }
);

migratedTest('parser cache: query eviction helpers treat invalid inputs as safe no-ops', async () => {
  const version = '2.3.0-go.1';
  const ns = getPatternMatchCacheNamespace(version, 'hash-1');
  parsedReleaseCacheQueries.set('Movie:movie', version, '{"ok":true}');
  seedPatternCacheEntry('Title', ns, '{"a":true}');
  db.execute('UPDATE pattern_match_cache SET created_at = ?', daysAgo(40));

  assertEquals(parsedReleaseCacheQueries.deleteOldVersions(''), 0);
  assertEquals(patternMatchCacheQueries.deleteOldVersions(''), 0);
  assertEquals(patternMatchCacheQueries.deleteOlderThan(0), 0);
  assertEquals(patternMatchCacheQueries.deleteOlderThan(-10), 0);
  assertEquals(patternMatchCacheQueries.deleteOlderThan(Number.NaN), 0);
  assertEquals(getParsedReleaseCacheStats().total, 1);
  assertEquals(getPatternMatchCacheStats().total, 1);

  // Direct call with default options applies the 30-day age cap.
  await withParserHealthStub(
    () => Response.json({ status: 'ok', version }),
    async () => {
      assertEquals(await cleanupOldCacheEntries(), 1);
      assertEquals(getParsedReleaseCacheStats().total, 1);
      assertEquals(getPatternMatchCacheStats().total, 0);
    }
  );
});
