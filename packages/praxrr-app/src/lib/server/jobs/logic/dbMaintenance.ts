import { cleanupOldCacheEntries } from '#arr/parser/index.ts';
import { db } from '#db/db.ts';
import { dbMaintenanceSettingsQueries } from '#db/queries/dbMaintenanceSettings.ts';
import { pcdOpHistoryQueries } from '#db/queries/pcdOpHistory.ts';
import { getTotalSizeBytes, optimizeAndCheckpoint, vacuumIfWorthwhile } from '#db/storage.ts';
import { withDatabaseOverrideLock } from '#pcd/core/databaseLock.ts';
import { pruneInactiveOps } from '#pcd/ops/pruneOps.ts';
import type { DbMaintenanceRunResult, DbVacuumOutcome } from '#shared/maintenance/types.ts';

/** Rows per DELETE. Queries block the event loop, so a large backlog goes in short steps. */
const HISTORY_BATCH_SIZE = 2000;
/** Cap the parser `/health` probe so an unresponsive parser cannot stall nightly maintenance. */
const PARSER_CLEANUP_HEALTH_TIMEOUT_MS = 2_000;

async function pruneHistory(databaseId: number, retentionDays: number, onDeleted: (rows: number) => void) {
  for (;;) {
    const deleted = pcdOpHistoryQueries.pruneBatch(databaseId, retentionDays, HISTORY_BATCH_SIZE);
    onDeleted(deleted);
    if (deleted < HISTORY_BATCH_SIZE) return;
    // Let pending requests run between batches.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/**
 * Run one maintenance pass and store its result for the settings panel. Each database is pruned under
 * its writer lock, so imports, reverts and compiles never see rows vanish midway. Safe to repeat: a
 * second pass finds nothing left to prune. Rethrows a failure after recording it.
 */
export async function runDbMaintenance(): Promise<DbMaintenanceRunResult> {
  const { retentionDays, vacuumEnabled } = dbMaintenanceSettingsQueries.get();
  const startedAt = Date.now();
  const sizeBytesBefore = getTotalSizeBytes();
  let historyRowsDeleted = 0;
  let opsDeleted = 0;
  let parserCacheRowsDeleted = 0;
  let vacuum: DbVacuumOutcome | null = null;

  const record = (status: DbMaintenanceRunResult['status']): DbMaintenanceRunResult => {
    const result: DbMaintenanceRunResult = {
      status,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      historyRowsDeleted,
      opsDeleted,
      parserCacheRowsDeleted,
      vacuum,
      sizeBytesBefore,
      sizeBytesAfter: getTotalSizeBytes(),
    };
    dbMaintenanceSettingsQueries.recordRun(result);
    return result;
  };

  try {
    const databases = db.query<{ id: number }>('SELECT id FROM database_instances ORDER BY id');
    for (const { id } of databases) {
      await withDatabaseOverrideLock(id, async () => {
        opsDeleted += pruneInactiveOps(id, retentionDays);
        await pruneHistory(id, retentionDays, (rows) => (historyRowsDeleted += rows));
      });
    }

    parserCacheRowsDeleted = await cleanupOldCacheEntries({
      patternMaxAgeDays: retentionDays,
      healthTimeoutMs: PARSER_CLEANUP_HEALTH_TIMEOUT_MS,
    });

    optimizeAndCheckpoint();
    vacuum = !vacuumEnabled ? 'disabled' : vacuumIfWorthwhile() ? 'completed' : 'not_needed';
  } catch (error) {
    try {
      record('failure');
    } catch {
      // Recording can fail for the same reason (a full disk); the original error is the one to report.
    }
    throw error;
  }
  return record('success');
}
