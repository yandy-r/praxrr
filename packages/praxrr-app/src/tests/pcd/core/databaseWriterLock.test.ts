/**
 * Regression (YAN-2013): pull sync and operation writes share the per-database writer lock with
 * bundle import / conflict override / revert / re-enable; sync never imports or compiles a disabled
 * database; and an auto-disable (failed cache build) drops the registered cache so it is not served.
 */
import { assert, assertEquals, assertFalse } from '@std/assert';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { compile } from '#pcd/database/compiler.ts';
import { getCache, getCachedDatabaseIds } from '#pcd/database/registry.ts';
import { withDatabaseOverrideLock } from '#pcd/conflicts/override.ts';
import { pcdManager } from '#pcd/index.ts';
import { bundleTest, createPcd, liveCache, namesIn, regexData, seedEntity } from '../bundles/bundleTestHelpers.ts';
import { migratedTest } from '../snapshots/rollbackTestHelpers.ts';
import { cfDescription, cfYaml, setUpGitFixture, writeEntity } from '../incoming/incomingTestHelpers.ts';

/** Hold the database's writer lock until `release()` is called (as an import or re-enable would). */
async function holdLock(databaseId: number): Promise<{ release: () => void; done: Promise<void> }> {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let entered!: () => void;
  const enteredLock = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const done = withDatabaseOverrideLock(databaseId, async () => {
    entered();
    await held;
  });
  await enteredLock;
  return { release, done };
}

function track<T>(promise: Promise<T>): { promise: Promise<T>; settled: () => boolean } {
  let settled = false;
  const tracked = promise.finally(() => {
    settled = true;
  });
  return { promise: tracked, settled: () => settled };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

bundleTest('writer lock: writeOperation waits for a concurrent holder of the database lock', async () => {
  const databaseId = await createPcd();
  const lock = await holdLock(databaseId);

  const write = track(seedEntity(databaseId, 'regular_expression', regexData('Rx Locked')));
  await sleep(50);
  assertFalse(write.settled(), 'the write must queue behind the lock holder');
  assertEquals(namesIn(liveCache(databaseId), 'regular_expressions'), []);

  lock.release();
  await lock.done;
  await write.promise;
  assertEquals(namesIn(liveCache(databaseId), 'regular_expressions'), ['Rx Locked']);
});

bundleTest('writer lock: a write issued while holding the lock is re-entrant', async () => {
  const databaseId = await createPcd();
  await withDatabaseOverrideLock(databaseId, () =>
    seedEntity(databaseId, 'regular_expression', regexData('Rx Nested'))
  );
  assertEquals(namesIn(liveCache(databaseId), 'regular_expressions'), ['Rx Nested']);
});

bundleTest('auto-disable: a failed cache build disables the database and drops its registered cache', async () => {
  const databaseId = await createPcd();
  assert(getCache(databaseId));
  const instance = databaseInstancesQueries.getById(databaseId)!;
  await Deno.writeTextFile(`${instance.local_path}/deps/schema/ops/9999.broken.sql`, 'THIS IS NOT VALID SQL;');

  let threw = false;
  try {
    await compile(instance.local_path, databaseId);
  } catch {
    threw = true;
  }

  assert(threw);
  assertEquals(databaseInstancesQueries.getById(databaseId)?.enabled, 0);
  assertEquals(getCache(databaseId), undefined);
  assertFalse(getCachedDatabaseIds().includes(databaseId));
});

migratedTest('sync: waits for a concurrent lock holder before importing pulled changes', async () => {
  const fixture = await setUpGitFixture(async (local) => {
    await writeEntity(local, 'custom-formats/a.yaml', cfYaml('A', 'one'));
  });
  const { databaseId } = fixture;
  try {
    await writeEntity(fixture.upstreamPath, 'custom-formats/a.yaml', cfYaml('A', 'two'));
    await fixture.pushUpstream('upstream changes A');

    const lock = await holdLock(databaseId);
    const sync = track(pcdManager.sync(databaseId));
    await sleep(500);
    assertFalse(sync.settled(), 'sync must not finish while another writer holds the lock');
    assertEquals(await cfDescription(databaseId, 'A'), 'one');

    lock.release();
    await lock.done;
    const result = await sync.promise;
    assertEquals(result.success, true, result.error);
    assertEquals(await cfDescription(databaseId, 'A'), 'two');
  } finally {
    await fixture.cleanup();
  }
});

migratedTest('sync: a disabled database is neither imported nor compiled', async () => {
  const fixture = await setUpGitFixture(async (local) => {
    await writeEntity(local, 'custom-formats/a.yaml', cfYaml('A', 'one'));
  });
  const { databaseId } = fixture;
  try {
    await writeEntity(fixture.upstreamPath, 'custom-formats/a.yaml', cfYaml('A', 'two'));
    await fixture.pushUpstream('upstream changes A');
    const syncedAtBefore = databaseInstancesQueries.getById(databaseId)?.last_synced_at ?? null;
    // Auto-disable leaves no cache registered (see the compile test above).
    databaseInstancesQueries.disable(databaseId);
    const { invalidate } = await import('#pcd/database/compiler.ts');
    invalidate(databaseId);

    const result = await pcdManager.sync(databaseId);

    assertFalse(result.success);
    assertEquals(getCache(databaseId), undefined, 'sync must not register a cache for a disabled database');
    assertEquals(databaseInstancesQueries.getById(databaseId)?.last_synced_at ?? null, syncedAtBefore);
  } finally {
    await fixture.cleanup();
  }
});

migratedTest('sync: a database disabled while the sync waited for the lock is skipped', async () => {
  const fixture = await setUpGitFixture(async (local) => {
    await writeEntity(local, 'custom-formats/a.yaml', cfYaml('A', 'one'));
  });
  const { databaseId } = fixture;
  try {
    await writeEntity(fixture.upstreamPath, 'custom-formats/a.yaml', cfYaml('A', 'two'));
    await fixture.pushUpstream('upstream changes A');
    const { invalidate } = await import('#pcd/database/compiler.ts');

    const lock = await holdLock(databaseId);
    const sync = pcdManager.sync(databaseId);
    await sleep(500);
    // The lock holder fails and auto-disables the database (as a failed re-enable would).
    databaseInstancesQueries.disable(databaseId);
    invalidate(databaseId);
    lock.release();
    await lock.done;

    const result = await sync;
    assertFalse(result.success);
    assertEquals(getCache(databaseId), undefined);
    assertEquals(databaseInstancesQueries.getById(databaseId)?.enabled, 0);
  } finally {
    await fixture.cleanup();
  }
});
