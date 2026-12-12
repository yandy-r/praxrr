/**
 * Prune `arr_trash_guide_namespaces` rows left behind by deleted TRaSH sources.
 *
 * A row is removed only when its source no longer exists AND the caller's fresh, complete list of
 * the instance's Arr CF/QP names shows that nothing still carries the row's suffix. Otherwise the
 * row stays, so orphaned Arr items keep an index no other source can take. Pruned indexes are
 * recorded as the instance's high-water mark and never allocated again.
 */

import { arrTrashNamespaceQueries } from '#db/queries/arrTrashNamespaces.ts';
import { logger } from '#logger/logger.ts';
import { getTrailingNamespaceSuffix, getTrashGuideNamespaceSuffix } from './namespace.ts';

const SOURCE = 'TrashNamespaces';

/**
 * Remove orphaned TRaSH namespace rows for an instance. `remoteNames` must be every CF and QP name
 * currently on the Arr instance (unfiltered). Returns the pruned namespace indexes.
 */
export async function pruneOrphanedTrashNamespaces(
  instanceId: number,
  remoteNames: Iterable<string>
): Promise<number[]> {
  const orphaned = arrTrashNamespaceQueries.listOrphaned(instanceId);
  if (orphaned.length === 0) return [];

  const suffixesInUse = new Set<string>();
  for (const name of remoteNames) suffixesInUse.add(getTrailingNamespaceSuffix(name));

  const pruned: number[] = [];
  for (const row of orphaned) {
    if (suffixesInUse.has(getTrashGuideNamespaceSuffix(row.namespaceIndex))) continue;
    if (await arrTrashNamespaceQueries.prune(instanceId, row.sourceId, row.namespaceIndex)) {
      pruned.push(row.namespaceIndex);
    }
  }

  if (pruned.length > 0) {
    await logger.info('Pruned TRaSH namespaces of deleted sources', {
      source: SOURCE,
      meta: { instanceId, prunedIndexes: pruned },
    });
  }
  return pruned;
}
