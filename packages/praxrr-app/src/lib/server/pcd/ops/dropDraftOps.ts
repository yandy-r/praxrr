/**
 * Drop draft operations ("discard changes") and rebuild the cache without them.
 */

import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { pcdOpHistoryQueries } from '#db/queries/pcdOpHistory.ts';
import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { logger } from '#logger/logger.ts';
import { uuid } from '#shared/utils/uuid.ts';
import { withDatabaseOverrideLock } from '../core/databaseLock.ts';
import { compile } from '../database/compiler.ts';

interface DropDraftOpsResult {
  batchId: string;
  dropped: number;
}

/**
 * Drop every op in `opIds` that is still a draft of `databaseId`; anything else is ignored. A failed
 * recompile is logged, not thrown: the drop itself is already persisted.
 */
export function dropDraftOps(databaseId: number, opIds: Iterable<number>): Promise<DropDraftOpsResult> {
  return withDatabaseOverrideLock(databaseId, () => dropDraftOpsLocked(databaseId, opIds));
}

async function dropDraftOpsLocked(databaseId: number, opIds: Iterable<number>): Promise<DropDraftOpsResult> {
  const batchId = uuid();
  let dropped = 0;
  for (const opId of opIds) {
    const op = pcdOpsQueries.getById(opId);
    if (!op || op.database_id !== databaseId || op.state !== 'draft') continue;
    if (!pcdOpsQueries.update(opId, { state: 'dropped' })) continue;
    pcdOpHistoryQueries.create({ opId, databaseId, batchId, status: 'dropped' });
    dropped += 1;
  }

  const instance = databaseInstancesQueries.getById(databaseId);
  if (dropped > 0 && instance?.enabled) {
    try {
      await compile(instance.local_path, databaseId);
    } catch (err) {
      await logger.error('Failed to recompile cache after drop', {
        source: 'changes',
        meta: { databaseId, error: String(err) },
      });
    }
  }

  return { batchId, dropped };
}
