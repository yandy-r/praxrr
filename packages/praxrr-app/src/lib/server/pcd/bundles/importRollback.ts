import { withOpCreationRecorder, type CreatedOpRecord } from '#db/opCreationRecorder.ts';
import { databaseInstancesQueries, disableDatabaseInstance } from '#db/queries/databaseInstances.ts';
import { pcdOpsQueries, type PcdOp } from '#db/queries/pcdOps.ts';
import { logger } from '#logger/logger.ts';
import { withDatabaseOverrideLock } from '../conflicts/override.ts';
import { compile, invalidate, withAutoOverrideSuppressed } from '../database/compiler.ts';
import { isFailedWriteResult } from './importEntityWrite.ts';

export const SOURCE = 'PCDBundleImport';

export function describeIncompleteRollback(rollback: BundleRollbackResult): string {
  if (!rollback.restored) return 'rollback was incomplete: operations could not be restored; the database was disabled';
  if (!rollback.recompiled) {
    return 'rollback was incomplete: operations were restored but the cache rebuild failed; the database was disabled';
  }
  return 'rollback was incomplete: operations were restored but history written by the rollback recompile could not be removed';
}

/**
 * A single-entity import failed after writing and its compensating rollback did not complete: the
 * pre-import ops could not be restored, or the cache rebuild failed, so the database may be disabled
 * or hold a hybrid of pre- and post-import rows. The message names the import's cause and what the
 * rollback left behind.
 */
export class ImportRollbackIncompleteError extends Error {
  constructor(cause: string, incomplete: string, options?: ErrorOptions) {
    super(`${cause} — ${incomplete}`, options);
    this.name = 'ImportRollbackIncompleteError';
  }
}

/**
 * Single-entity import (the legacy `POST /api/v1/pcd/import` body): run `write` under the same
 * per-database override lock as a bundle import, recording every op/history row it creates. When
 * `write` throws or returns `{ success: false }` after writing anything, the bundle importer's
 * compensating rollback restores the pre-import `pcd_ops` snapshot and rebuilds the cache, so a
 * late step failure never leaves a partially imported entity behind. A failure before any write
 * (e.g. a reference pre-check) is returned or rethrown unchanged. When the rollback itself is
 * incomplete, `ImportRollbackIncompleteError` is thrown instead of returning the failed result.
 */
export function importEntityWithRollback<T>(databaseId: number, write: () => Promise<T>): Promise<T> {
  return withDatabaseOverrideLock(databaseId, async () => {
    const instance = databaseInstancesQueries.getById(databaseId);
    if (!instance) throw new Error(`Database ${databaseId} not found`);
    const snapshot = pcdOpsQueries.listByDatabase(databaseId);
    const created: CreatedOpRecord = { opIds: [], historyIds: [], updatedOpIds: [] };
    const wrote = () => created.opIds.length > 0 || created.historyIds.length > 0 || created.updatedOpIds.length > 0;
    // Returns null when the rollback is complete, otherwise a description of what was left behind.
    const rollback = async (cause: string): Promise<string | null> => {
      await logger.error('Entity import failed after writing; rolling back', {
        source: SOURCE,
        meta: { databaseId, createdOps: created.opIds.length, error: cause },
      });
      const outcome = await rollbackLiveImport(
        databaseId,
        instance.local_path,
        snapshot,
        created,
        instance.enabled === 1
      );
      return outcome.restored && outcome.recompiled && !outcome.cleanupFailed
        ? null
        : describeIncompleteRollback(outcome);
    };

    let result: T;
    try {
      result = await withOpCreationRecorder(created, write);
    } catch (error) {
      if (!wrote()) throw error;
      const cause = error instanceof Error ? error.message : String(error);
      const incomplete = await rollback(cause);
      if (incomplete) throw new ImportRollbackIncompleteError(cause, incomplete, { cause: error });
      throw error;
    }

    if (isFailedWriteResult(result) && wrote()) {
      const cause = result.error || 'Import failed';
      const incomplete = await rollback(cause);
      if (incomplete) throw new ImportRollbackIncompleteError(cause, incomplete);
    }
    return result;
  });
}

/**
 * Undo a failed live import: restore every pre-existing op row the import touched, delete every
 * op/history row it created, then rebuild the cache. If the restore itself fails the rows may be a
 * hybrid, so the database is disabled (same signal as a failed cache build).
 */
export interface BundleRollbackResult {
  restored: boolean;
  recompiled: boolean;
  /** True when the rollback recompile's own history cleanup failed. */
  cleanupFailed: boolean;
}

export async function rollbackLiveImport(
  databaseId: number,
  localPath: string,
  snapshot: ReadonlyArray<PcdOp>,
  created: CreatedOpRecord,
  wasEnabled: boolean
): Promise<BundleRollbackResult> {
  // A failed cache build disables the database instance (cache.ts). A successful rollback must
  // restore the enabled state the instance had before the import.
  const restoreEnabled = () => {
    if (wasEnabled) databaseInstancesQueries.enable(databaseId);
  };
  try {
    pcdOpsQueries.restoreImportSnapshot(databaseId, snapshot, created);
  } catch (restoreError) {
    let disabled = false;
    try {
      disabled = disableDatabaseInstance(databaseId);
    } catch {
      // Best effort: never replace the original import error.
    }
    invalidate(databaseId);
    await logger.error('Failed to restore operations after failed bundle import', {
      source: SOURCE,
      meta: { databaseId, disabled, error: String(restoreError) },
    });
    return { restored: false, recompiled: false, cleanupFailed: false };
  }

  // Rebuild the cache from the restored rows. Every compile records a `pcd_op_history` batch for the
  // pre-existing ops; record and delete those rows too so the rollback leaves history exactly as it
  // was before the import (the cache itself is unaffected by history rows).
  invalidate(databaseId);
  const rebuilt: CreatedOpRecord = { opIds: [], historyIds: [], updatedOpIds: [] };
  try {
    await withAutoOverrideSuppressed(databaseId, () =>
      withOpCreationRecorder(rebuilt, () => compile(localPath, databaseId))
    );
  } catch (compileError) {
    invalidate(databaseId);
    await logger.error('Failed to recompile after rolling back bundle import', {
      source: SOURCE,
      meta: { databaseId, error: String(compileError) },
    });
    return { restored: true, recompiled: false, cleanupFailed: false };
  }
  try {
    pcdOpsQueries.restoreImportSnapshot(databaseId, snapshot, rebuilt);
  } catch (restoreError) {
    await logger.error('Failed to remove history written by the rollback recompile', {
      source: SOURCE,
      meta: { databaseId, error: String(restoreError) },
    });
    restoreEnabled();
    return { restored: true, recompiled: true, cleanupFailed: true };
  }
  restoreEnabled();
  return { restored: true, recompiled: true, cleanupFailed: false };
}
