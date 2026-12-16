/**
 * Regression (YAN-3541): unlinking a database dropped its cache and deleted its row without the
 * per-database writer lock, so it could finish while an import, export or compile was running, and a
 * compile could then register a cache for a database that no longer existed. Unlink now queues on the
 * lock, and a compile that queued behind an unlink refuses to register a cache for the deleted id.
 */
import { assert, assertEquals, assertFalse, assertRejects } from '@std/assert';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { withDatabaseOverrideLock } from '#pcd/core/databaseLock.ts';
import { compile } from '#pcd/database/compiler.ts';
import { getCache } from '#pcd/database/registry.ts';
import { pcdManager } from '#pcd/index.ts';
import { bundleTest, createPcd } from '../bundles/bundleTestHelpers.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Hold the database's writer lock (as an in-flight import or compile would) until `release()`. */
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

bundleTest('unlink: waits for in-flight work holding the database lock', async () => {
  const databaseId = await createPcd();
  const localPath = databaseInstancesQueries.getById(databaseId)!.local_path;
  const lock = await holdLock(databaseId);

  let settled = false;
  const unlink = pcdManager.unlink(databaseId).finally(() => {
    settled = true;
  });
  await sleep(100);

  assertFalse(settled, 'unlink must queue behind the lock holder');
  assert(databaseInstancesQueries.getById(databaseId), 'the row must survive while work is in flight');
  assert(getCache(databaseId), 'the cache must survive while work is in flight');

  lock.release();
  await lock.done;
  await unlink;

  assertEquals(databaseInstancesQueries.getById(databaseId), undefined);
  assertEquals(getCache(databaseId), undefined);
  assertFalse(
    await Deno.stat(localPath).then(
      () => true,
      () => false
    ),
    'the clone folder is removed'
  );
});

bundleTest('unlink: a compile queued behind it does not register a cache for the deleted database', async () => {
  const databaseId = await createPcd();
  const localPath = databaseInstancesQueries.getById(databaseId)!.local_path;
  const lock = await holdLock(databaseId);

  const unlink = pcdManager.unlink(databaseId);
  const queuedCompile = assertRejects(() => compile(localPath, databaseId), Error, 'no longer exists');

  lock.release();
  await lock.done;
  await unlink;
  await queuedCompile;

  assertEquals(getCache(databaseId), undefined, 'no orphan cache for a deleted database id');
});

bundleTest('compile: refuses to register a cache for a database id that does not exist', async () => {
  const databaseId = await createPcd();
  const localPath = databaseInstancesQueries.getById(databaseId)!.local_path;
  await pcdManager.unlink(databaseId);

  await assertRejects(() => compile(localPath, databaseId), Error, 'no longer exists');
  assertEquals(getCache(databaseId), undefined);
});
