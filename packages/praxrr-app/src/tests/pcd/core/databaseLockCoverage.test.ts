/**
 * Regression (YAN-747): a failed base-op import restores the rows it touched from a snapshot, so a
 * concurrent edit to one of them was reverted. Every `pcd_ops` writer (import, export, align, draft
 * drop, batch repair, snapshot rollback, compile) must queue on the per-database writer lock.
 */
import { assertEquals, assertFalse, assertRejects } from '@std/assert';
import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { pcdSnapshotQueries } from '#db/queries/pcdSnapshots.ts';
import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { alignConflict } from '#pcd/conflicts/align.ts';
import { withDatabaseOverrideLock } from '#pcd/core/databaseLock.ts';
import { compile } from '#pcd/database/compiler.ts';
import { dropDraftOps } from '#pcd/ops/dropDraftOps.ts';
import { exportDraftOps } from '#pcd/ops/exporter.ts';
import { __testOnly_importBaseOpsDeps, importBaseOps } from '#pcd/ops/importBaseOps.ts';
import { repairExportBatchOps } from '#pcd/ops/repairExportBatches.ts';
import { computePublishedOpIds, computeStateHash } from '#pcd/snapshots/fingerprint.ts';
import { restore } from '#pcd/snapshots/rollback/restore.ts';
import { bundleTest, createPcd } from '../bundles/bundleTestHelpers.ts';
import { cfYaml, setUpGitFixture, writeEntity } from '../incoming/incomingTestHelpers.ts';
import { migratedTest } from '../snapshots/rollbackTestHelpers.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function createOp(databaseId: number, origin: 'base' | 'user', state: 'draft' | 'published'): number {
  return pcdOpsQueries.create({ databaseId, origin, state, source: 'local', sql: 'SELECT 1;' });
}

/**
 * Start an import that updates `opId`, let `edit` run while it is in flight, then fail the import
 * so it rolls back. Returns once both have settled.
 */
async function editDuringFailingImport(
  fixture: { databaseId: number; localPath: string },
  opId: number,
  edit: () => Promise<unknown>
): Promise<void> {
  const originalCompile = __testOnly_importBaseOpsDeps.compile;
  const touched = deferred();
  const fail = deferred();
  __testOnly_importBaseOpsDeps.compile = async () => {
    pcdOpsQueries.update(opId, { metadata: '{"touched":"by import"}' });
    touched.resolve();
    await fail.promise;
    throw new Error('import compile failed');
  };
  try {
    const failedImport = assertRejects(
      () => importBaseOps(fixture.databaseId, fixture.localPath),
      Error,
      'import compile failed'
    );
    await touched.promise;
    const edited = edit();
    await sleep(100);
    fail.resolve();
    await failedImport;
    await edited;
  } finally {
    __testOnly_importBaseOpsDeps.compile = originalCompile;
  }
}

migratedTest('failed import: its rollback does not revert a concurrent conflict align', async () => {
  const fixture = await setUpGitFixture((local) => writeEntity(local, 'custom-formats/a.yaml', cfYaml('A', 'one')));
  try {
    const opId = createOp(fixture.databaseId, 'user', 'published');
    await editDuringFailingImport(fixture, opId, () => alignConflict({ databaseId: fixture.databaseId, opId }));

    const op = pcdOpsQueries.getById(opId);
    assertEquals(op?.state, 'dropped');
    assertEquals(op?.metadata, null, "the import's own update must still be rolled back");
  } finally {
    await fixture.cleanup();
  }
});

migratedTest('failed import: its rollback does not revert a concurrent draft drop', async () => {
  const fixture = await setUpGitFixture((local) => writeEntity(local, 'custom-formats/a.yaml', cfYaml('A', 'one')));
  try {
    const opId = createOp(fixture.databaseId, 'base', 'draft');
    await editDuringFailingImport(fixture, opId, () => dropDraftOps(fixture.databaseId, [opId]));

    const op = pcdOpsQueries.getById(opId);
    assertEquals(op?.state, 'dropped');
    assertEquals(op?.metadata, null, "the import's own update must still be rolled back");
  } finally {
    await fixture.cleanup();
  }
});

const localPath = (databaseId: number) => databaseInstancesQueries.getById(databaseId)!.local_path;

const LOCKED_WRITERS: Record<string, (databaseId: number) => Promise<() => Promise<unknown>>> = {
  importBaseOps: async (id) => () => importBaseOps(id, localPath(id)),
  exportDraftOps: async (id) => () => exportDraftOps(id, [createOp(id, 'base', 'draft')], 'export'),
  alignConflict: async (id) => () => alignConflict({ databaseId: id, opId: createOp(id, 'user', 'published') }),
  dropDraftOps: async (id) => () => dropDraftOps(id, [createOp(id, 'base', 'draft')]),
  repairExportBatchOps: async (id) => () => repairExportBatchOps(id),
  compile: async (id) => () => compile(localPath(id), id),
  'snapshot restore': async (id) => {
    const opId = createOp(id, 'user', 'published');
    const hash = await computeStateHash(id);
    const snapshot = pcdSnapshotQueries.create({
      databaseId: id,
      type: 'manual',
      trigger: 'manual',
      opsSequenceMaxId: opId,
      opsCountBase: 0,
      opsCountUser: 1,
      cacheStateHash: hash,
      publishedOpIds: computePublishedOpIds(id),
    });
    const noopCompile = async () => ({ schema: 0, base: 0, tweaks: 0, user: 0, timing: 0 });
    return () => restore(snapshot.id, hash ?? '', { deps: { compile: noopCompile } });
  },
};

for (const [name, prepare] of Object.entries(LOCKED_WRITERS)) {
  bundleTest(`writer lock: ${name} waits for a concurrent holder of the database lock`, async () => {
    const databaseId = await createPcd();
    const run = await prepare(databaseId);
    const entered = deferred();
    const release = deferred();
    const holder = withDatabaseOverrideLock(databaseId, () => {
      entered.resolve();
      return release.promise;
    });
    await entered.promise;

    let settled = false;
    const pending = run().finally(() => {
      settled = true;
    });
    await sleep(300);
    const settledWhileLocked = settled;

    release.resolve();
    await holder;
    await pending;
    assertFalse(settledWhileLocked, `${name} must queue behind the lock holder`);
  });
}

Deno.test('writer lock: work detached from a finished holder queues like any other writer', async () => {
  const databaseId = -747;
  const firstDone = deferred();
  const order: string[] = [];
  let detached!: Promise<void>;
  await withDatabaseOverrideLock(databaseId, async () => {
    detached = firstDone.promise.then(() =>
      withDatabaseOverrideLock(databaseId, async () => {
        order.push('detached');
      })
    );
  });

  const second = withDatabaseOverrideLock(databaseId, async () => {
    firstDone.resolve();
    await sleep(20);
    order.push('second');
  });
  await Promise.all([second, detached]);
  assertEquals(order, ['second', 'detached']);
});
