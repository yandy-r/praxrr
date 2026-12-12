/**
 * Pruning of `arr_trash_guide_namespaces` rows left by deleted TRaSH sources (YAN-1272):
 * a row goes only when its source is gone and no Arr CF/QP still carries its suffix, and a
 * pruned index is never allocated again.
 */
import { assertEquals } from '@std/assert';
import { config } from '#config';
import { db } from '#db/db.ts';
import { runMigrations } from '#db/migrations.ts';
import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { arrTrashNamespaceQueries } from '#db/queries/arrTrashNamespaces.ts';
import { logger } from '#logger/logger.ts';
import { scanForStaleItems } from '#sync/cleanup.ts';
import { getTrashGuideNamespaceSuffix } from '#sync/namespace.ts';
import { pruneOrphanedTrashNamespaces } from '#sync/trashNamespacePrune.ts';

const DELETED_SOURCE_A = 901;
const DELETED_SOURCE_B = 902;

function persistedIndexes(instanceId: number): Record<number, number> {
  const rows = db.query<{ source_id: number; namespace_index: number }>(
    'SELECT source_id, namespace_index FROM arr_trash_guide_namespaces WHERE instance_id = ?',
    instanceId
  );
  return Object.fromEntries(rows.map((row) => [row.source_id, row.namespace_index]));
}

function createLiveSource(name: string): number {
  db.execute(
    `INSERT INTO trash_guide_sources (name, repository_url, local_path, arr_type) VALUES (?, '', '', 'radarr')`,
    name
  );
  return db.queryFirst<{ id: number }>('SELECT id FROM trash_guide_sources WHERE name = ?', name)!.id;
}

/** Real migrated scratch DB with one Radarr instance; logging silenced. */
function migratedTest(name: string, fn: (instanceId: number) => Promise<void>): void {
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      const originalBasePath = config.paths.base;
      const tempBasePath = `/tmp/praxrr-tests/trash-namespace-prune-${crypto.randomUUID()}`;
      await Deno.mkdir(tempBasePath, { recursive: true });
      const originals = { warn: logger.warn, info: logger.info, debug: logger.debug, error: logger.error };

      db.close();
      config.setBasePath(tempBasePath);
      try {
        await db.initialize();
        await runMigrations();
        logger.warn = async () => {};
        logger.info = async () => {};
        logger.debug = async () => {};
        logger.error = async () => {};
        const instanceId = arrInstancesQueries.create({
          name: 'Test Radarr',
          type: 'radarr',
          url: 'http://localhost:7878',
          apiKey: 'test',
        });
        await fn(instanceId);
      } finally {
        Object.assign(logger, originals);
        db.close();
        config.setBasePath(originalBasePath);
        await Deno.remove(tempBasePath, { recursive: true }).catch(() => {});
      }
    },
  });
}

migratedTest('TRaSH namespace prune: removes only deleted sources whose suffix no Arr item carries', async (id) => {
  const live = createLiveSource('Live Source');
  arrTrashNamespaceQueries.getOrCreate(id, live); // 1
  arrTrashNamespaceQueries.getOrCreate(id, DELETED_SOURCE_A); // 2
  arrTrashNamespaceQueries.getOrCreate(id, DELETED_SOURCE_B); // 3

  // Deleted source A still has an orphaned CF on the Arr; deleted source B has nothing left.
  // The live source has nothing on the Arr either, but its row must stay.
  const remoteNames = [`Orphan CF${getTrashGuideNamespaceSuffix(2)}`, 'Hand-made CF'];
  assertEquals(await pruneOrphanedTrashNamespaces(id, remoteNames), [3]);
  assertEquals(persistedIndexes(id), { [live]: 1, [DELETED_SOURCE_A]: 2 });

  // Once the orphaned CF is gone, source A's row goes too.
  assertEquals(await pruneOrphanedTrashNamespaces(id, ['Hand-made CF']), [2]);
  assertEquals(persistedIndexes(id), { [live]: 1 });
});

migratedTest('TRaSH namespace prune: a longer suffix sharing a prefix does not keep a row', async (id) => {
  arrTrashNamespaceQueries.getOrCreate(id, DELETED_SOURCE_A); // 1
  // Index 2's suffix ends with index 1's characters; only an exact trailing run counts.
  arrTrashNamespaceQueries.getOrCreate(id, DELETED_SOURCE_B); // 2
  assertEquals(await pruneOrphanedTrashNamespaces(id, [`CF${getTrashGuideNamespaceSuffix(2)}`]), [1]);
  assertEquals(persistedIndexes(id), { [DELETED_SOURCE_B]: 2 });
});

migratedTest('TRaSH namespace prune: pruned indexes are never reused', async (id) => {
  arrTrashNamespaceQueries.getOrCreate(id, DELETED_SOURCE_A); // 1
  arrTrashNamespaceQueries.getOrCreate(id, DELETED_SOURCE_B); // 2
  assertEquals(await pruneOrphanedTrashNamespaces(id, []), [1, 2]);
  assertEquals(persistedIndexes(id), {});

  // No rows remain, but the instance still reports the highest index ever used, so the
  // fresh-instance upgrade guard does not re-engage and predictions start above it.
  assertEquals(arrTrashNamespaceQueries.getMaxIndex(id), 2);

  const next = createLiveSource('Next Source');
  assertEquals(arrTrashNamespaceQueries.getOrCreate(id, next), 3);

  // Pruning a lower index later never lowers the high-water mark.
  const another = createLiveSource('Another Source');
  assertEquals(arrTrashNamespaceQueries.getOrCreate(id, another), 4);
  db.execute('DELETE FROM trash_guide_sources WHERE id = ?', next);
  assertEquals(await pruneOrphanedTrashNamespaces(id, []), [3]);
  assertEquals(arrTrashNamespaceQueries.getMaxIndex(id), 4);
  assertEquals(arrTrashNamespaceQueries.getOrCreate(id, createLiveSource('Third Source')), 5);
});

migratedTest('TRaSH namespace prune: the cleanup scan prunes using every remote CF and QP name', async (id) => {
  arrTrashNamespaceQueries.getOrCreate(id, DELETED_SOURCE_A); // 1: QP still on the Arr
  arrTrashNamespaceQueries.getOrCreate(id, DELETED_SOURCE_B); // 2: nothing left
  const client = {
    getCustomFormats: async () => [],
    getQualityProfiles: async () => [{ id: 7, name: `Orphan QP${getTrashGuideNamespaceSuffix(1)}` }],
  } as never;

  await scanForStaleItems(client, id);
  assertEquals(persistedIndexes(id), { [DELETED_SOURCE_A]: 1 });
  assertEquals(arrTrashNamespaceQueries.getMaxIndex(id), 2);
});
