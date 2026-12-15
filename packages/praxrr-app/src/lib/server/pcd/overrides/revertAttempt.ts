/**
 * Local overrides revert/undo: the atomic drop/reactivate/recompile/verify attempt.
 */

import { withOpCreationRecorder, type CreatedOpRecord } from '#db/opCreationRecorder.ts';
import {
  databaseInstancesQueries,
  disableDatabaseInstance,
  type DatabaseInstance,
} from '#db/queries/databaseInstances.ts';
import { pcdOpHistoryQueries } from '#db/queries/pcdOpHistory.ts';
import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { logger } from '#logger/logger.ts';
import { dropOp } from '../conflicts/overrideUtils.ts';
import { compile, invalidate, withAutoOverrideSuppressed } from '../database/compiler.ts';
import { snapshotService } from '../snapshots/service.ts';
import { listPublishedUserOps, sortedUnique } from './revertHelpers.ts';
import { OverrideRevertError } from './revertTypes.ts';

// ── Atomic attempt ──

export interface AttemptInput {
  databaseId: number;
  instance: DatabaseInstance;
  dropIds: readonly number[];
  reactivateIds: readonly number[];
  previouslyConflictedIds?: ReadonlySet<number>;
  batchId: string;
  /** Describes the revert or undo in the Snapshots tab. */
  snapshotDescription: string;
}

/** Ops whose latest history is a conflict or an `error` (a published op that silently stopped applying). */
function latestConflictedOpIds(databaseId: number): Set<number> {
  return new Set(
    pcdOpHistoryQueries
      .listLatestByDatabaseWithOps(databaseId, ['conflicted', 'conflicted_pending', 'error'])
      .map((entry) => entry.history.op_id)
  );
}

/**
 * Drops `dropIds`, reactivates `reactivateIds`, recompiles and verifies. On any failure the
 * op table is restored to its pre-attempt state (same pattern as `conflicts/override.ts`).
 *
 * A PCD snapshot is captured before the first write; if that fails nothing is written. It is kept
 * when the attempt succeeds, or when the op rows could not be restored, and deleted otherwise.
 *
 * @throws OverrideRevertError 409 `collateral_ops` | `conflict_after_revert` after a restore.
 */
export async function runAttempt(input: AttemptInput): Promise<void> {
  const { databaseId, instance, dropIds, reactivateIds, batchId } = input;

  const snapshot = pcdOpsQueries.listByDatabase(databaseId);
  const beforePublished = new Set(
    snapshot.filter((op) => op.origin === 'user' && op.state === 'published').map((op) => op.id)
  );
  const beforeConflicted = latestConflictedOpIds(databaseId);
  const expectedPublished = new Set(beforePublished);
  for (const id of dropIds) expectedPublished.delete(id);
  for (const id of reactivateIds) expectedPublished.add(id);

  const pcdSnapshot = await snapshotService.createOverrideRevertSnapshot({
    databaseId,
    description: input.snapshotDescription,
  });

  const created: CreatedOpRecord = { opIds: [], historyIds: [], updatedOpIds: [] };

  /**
   * Undo the whole attempt: restore pre-existing rows verbatim, delete rows it created, rebuild.
   * @returns true when the op rows could not be restored (database disabled, state unknown).
   */
  const restore = async (reason: string): Promise<boolean> => {
    const wroteNothing =
      created.opIds.length === 0 && created.historyIds.length === 0 && created.updatedOpIds.length === 0;

    let restoreError: unknown = null;
    if (!wroteNothing) {
      try {
        pcdOpsQueries.restoreImportSnapshot(databaseId, snapshot, created);
      } catch (error) {
        restoreError = error;
      }
    }

    await logger.error('Override revert failed; restoring operations', {
      source: 'PCDOverrides',
      meta: { databaseId, dropIds, reactivateIds, error: reason },
    });

    if (restoreError !== null) {
      // The rows may be a hybrid: disable the database (same signal as a failed cache build).
      let disabled = false;
      try {
        disabled = disableDatabaseInstance(databaseId);
      } catch {
        // Best effort: never let this replace the original error.
      }
      invalidate(databaseId);
      await logger.error('Failed to restore operations after failed override revert', {
        source: 'PCDOverrides',
        meta: { databaseId, disabled, error: String(restoreError) },
      });
      return true;
    }

    // Nothing changed, so the snapshot would only be noise in the Snapshots tab.
    try {
      snapshotService.deleteSnapshot(pcdSnapshot.id);
    } catch (deleteError) {
      await logger.warn('Failed to delete the snapshot of a failed override revert', {
        source: 'PCDOverrides',
        meta: { databaseId, snapshotId: pcdSnapshot.id, error: String(deleteError) },
      });
    }

    if (wroteNothing) return false;

    const current = databaseInstancesQueries.getById(databaseId);
    if (!current?.enabled) {
      invalidate(databaseId);
      return false;
    }
    try {
      await withAutoOverrideSuppressed(databaseId, () => compile(current.local_path, databaseId));
    } catch (compileError) {
      invalidate(databaseId);
      await logger.error('Failed to recompile after restoring failed override revert', {
        source: 'PCDOverrides',
        meta: { databaseId, error: String(compileError) },
      });
    }
    return false;
  };

  const restoreFailedError = (cause: unknown): Error =>
    new Error(
      `Failed to restore local operations for database ${databaseId} after a failed revert; the database was disabled`,
      { cause }
    );

  let failure: OverrideRevertError | null = null;
  try {
    await withAutoOverrideSuppressed(databaseId, () =>
      withOpCreationRecorder(created, async () => {
        for (const id of dropIds) {
          if (!(await dropOp(databaseId, id, batchId))) throw new Error(`Failed to drop operation ${id}`);
        }
        for (const id of reactivateIds) {
          const updated = pcdOpsQueries.update(id, { state: 'published', supersededByOpId: null });
          if (!updated) throw new Error(`Failed to reactivate operation ${id}`);
          // Neutralize stale history so the recompile applies the op instead of re-dropping it.
          pcdOpHistoryQueries.create({
            opId: id,
            databaseId,
            batchId,
            status: 'applied',
            rowcount: null,
            conflictReason: 'override_undo',
          });
        }
        await compile(instance.local_path, databaseId);
      })
    );

    const afterPublished = new Set(listPublishedUserOps(databaseId).map((op) => op.id));
    const unexpected = [...afterPublished].filter((id) => !expectedPublished.has(id));
    const missing = [...expectedPublished].filter((id) => !afterPublished.has(id));
    if (unexpected.length > 0 || missing.length > 0) {
      failure = new OverrideRevertError(
        409,
        'collateral_ops',
        'Reverting would also drop other local operations; nothing was changed',
        { blockingOpIds: sortedUnique([...unexpected, ...missing]) }
      );
    } else {
      const newlyConflicted = pcdOpHistoryQueries
        .listLatestByDatabaseWithOps(databaseId, ['conflicted', 'conflicted_pending', 'error'])
        .filter(
          ({ history }) =>
            expectedPublished.has(history.op_id) &&
            !beforeConflicted.has(history.op_id) &&
            !(history.status !== 'error' && input.previouslyConflictedIds?.has(history.op_id))
        )
        .map(({ history }) => history.op_id);
      if (newlyConflicted.length > 0) {
        failure = new OverrideRevertError(
          409,
          'conflict_after_revert',
          'Reverting would make other local operations conflict; nothing was changed',
          { blockingOpIds: sortedUnique(newlyConflicted) }
        );
      }
    }
  } catch (error) {
    if (await restore(error instanceof Error ? error.message : String(error))) {
      throw restoreFailedError(error);
    }
    throw error;
  }

  if (failure) {
    if (await restore(failure.message)) throw restoreFailedError(failure);
    throw failure;
  }

  await snapshotService.pruneAutoSnapshots(databaseId);
}
