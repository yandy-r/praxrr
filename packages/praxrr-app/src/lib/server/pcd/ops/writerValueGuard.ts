/**
 * PCD writer value-guard gate: dry-runs user ops against the cache inside a savepoint.
 */

import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { getCache } from '../database/registry.ts';
import type { OperationLayer } from '../core/types.ts';
import type { ConflictStrategy } from '#pcd/conflicts/autoAlign/index.ts';
import {
  evaluateValueGuardApply,
  evaluateValueGuardError,
  isValueGuardBlockingStatus,
} from '../migration/valueGuardGate.ts';
import { type MigrationSqlOperation, serializeMigrationSqlOperation } from './writerSerialize.ts';

type ValueGuardGateResult = { ok: true } | { ok: false; error: string };

function resolveConflictStrategy(conflictStrategy: string | undefined): ConflictStrategy {
  if (conflictStrategy === 'override' || conflictStrategy === 'align' || conflictStrategy === 'ask') {
    return conflictStrategy;
  }

  throw new Error(`Invalid conflict strategy in database configuration: ${String(conflictStrategy)}`);
}

export function runValueGuardGate(
  databaseId: number,
  layer: OperationLayer,
  operations: MigrationSqlOperation[],
  actionId: string | null = null
): ValueGuardGateResult {
  if (layer !== 'user') {
    return { ok: true };
  }

  const cache = getCache(databaseId);
  if (!cache) {
    return { ok: false, error: 'Value-guard validation unavailable: cache not built' };
  }

  const cacheDb = cache.getRawDb();
  if (!cacheDb) {
    return { ok: false, error: 'Value-guard validation unavailable: cache not built' };
  }

  const instance = databaseInstancesQueries.getById(databaseId);
  if (!instance) {
    throw new Error(`Failed to resolve database instance ${databaseId} for value-guard execution`);
  }

  const conflictStrategy = resolveConflictStrategy(instance.conflict_strategy);

  cacheDb.exec('SAVEPOINT pcd_writer_value_guard');
  try {
    for (let i = 0; i < operations.length; i++) {
      const operation = operations[i];
      const { sql, metadataJson, desiredStateJson } = serializeMigrationSqlOperation(operation, actionId);
      if (sql.length === 0) {
        continue;
      }

      const beforeChanges = cacheDb.totalChanges;
      try {
        cacheDb.exec(sql);
      } catch (error) {
        const errorStr = String(error);
        const gateError = evaluateValueGuardError({
          conflictStrategy,
          error: errorStr,
          isUserOp: true,
          trackHistory: true,
          priorConflictReason: null,
        });

        if (isValueGuardBlockingStatus(gateError.status) || !gateError.shouldRecordHistory) {
          return {
            ok: false,
            error: `Value-guard gate failed to execute operation ${i + 1}: ${errorStr}`,
          };
        }

        continue;
      }

      const rowcount = cacheDb.totalChanges - beforeChanges;
      const gateResult = evaluateValueGuardApply({
        conflictStrategy,
        isUserOp: true,
        rowcount,
        db: cacheDb,
        metadataJson,
        desiredStateJson,
        priorConflictReason: null,
      });

      if (isValueGuardBlockingStatus(gateResult.status)) {
        return {
          ok: false,
          error: `Value-guard gate rejected operation ${i + 1} (${
            operation.metadata?.entity ?? 'operation'
          } "${operation.metadata?.name ?? ''}"): ${gateResult.conflictReason ?? gateResult.status}`,
        };
      }
    }

    return { ok: true };
  } finally {
    cacheDb.exec('ROLLBACK TO SAVEPOINT pcd_writer_value_guard');
    cacheDb.exec('RELEASE SAVEPOINT pcd_writer_value_guard');
  }
}
