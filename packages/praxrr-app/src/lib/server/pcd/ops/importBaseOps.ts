import { logger } from '#logger/logger.ts';
import { YAML_SEQUENCE_BASE, YAML_SEQUENCE_STRIDE } from './sequenceBands.ts';
import { pcdOpsQueries, type PcdOp } from '#db/queries/pcdOps.ts';
import { withOpCreationRecorder, type CreatedOpRecord } from '#db/opCreationRecorder.ts';
import { disableDatabaseInstance } from '#db/queries/databaseInstances.ts';
import type { PCDCache } from '#pcd/index.ts';
import { PCDCache as PCDCacheImpl } from '../database/cache.ts';
import { getRegisteredCache, withScopedCache } from '../database/registry.ts';
import { readMigrationEntitySources } from '#pcd/migration/reader.ts';
import { sortMigrationCandidatesByImportOrder } from '#pcd/migration/migrationImportUtils.ts';
import { withDatabaseOverrideLock } from '../core/databaseLock.ts';
import { compile, invalidate } from '../database/compiler.ts';
import { getCache } from '../database/registry.ts';
import { withRepoImportWriteContext } from './writer.ts';
import {
  ENTITY_OP_FILENAME_PREFIX,
  buildPublishedRepoBaseOpIndex,
  createSkippedEntityNames,
  hasBaseEntityByStableIdentity,
  matchingPublishedRepoBaseOpIds,
  recordUserHeldSkip,
} from './importBaseOpsRepoIndex.ts';
import {
  MigrationReaderError,
  isDeserializeResult,
  validateStableIdentityConflicts,
} from './importBaseOpsValidation.ts';

/**
 * Build the ephemeral import cache: a read-only replay of schema + base + tweaks
 * with the refresh set removed from the published base layer (so refreshed
 * entities look absent and get re-imported; all other base ops keep normal ordering), and NO user
 * layer and NO value-guard/history side effects (a full compile() here
 * replays user ops against the partially refreshed base and permanently drops
 * them). In-scope only via `withScopedCache`; never registered; closed by the caller.
 */
async function buildImportCache(
  pcdPath: string,
  databaseId: number,
  excludeOpIds: ReadonlySet<number>
): Promise<PCDCache> {
  const cache = new PCDCacheImpl(pcdPath, databaseId);
  try {
    await cache.buildReadOnly({
      layers: new Set<'schema' | 'base' | 'tweaks'>(['schema', 'base', 'tweaks']),
      excludeBaseOpIds: excludeOpIds,
    });
  } catch (error) {
    cache.close();
    throw error;
  }
  return cache;
}
type RepoImportWriteContext = Parameters<typeof withRepoImportWriteContext>[0];
type RepoImportWriteContextRunner = (
  context: RepoImportWriteContext,
  callback: () => Promise<unknown>
) => Promise<unknown>;

/** Dependencies `importBaseOps` resolves at call time; tests patch properties in place. */
export const __testOnly_importBaseOpsDeps = {
  readMigrationEntitySources,
  buildPublishedRepoBaseOpIndex,
  buildImportCache,
  getRegisteredCache,
  getCache,
  withRepoImportWriteContext: withRepoImportWriteContext as unknown as RepoImportWriteContextRunner,
  compile,
};

export {
  ENTITY_OP_FILENAME_PREFIX,
  buildPublishedRepoBaseOpIndex,
  createSkippedEntityNames,
  hasBaseEntityByStableIdentity,
  matchingPublishedRepoBaseOpIds,
  recordUserHeldSkip,
  type RepoOpIndex,
} from './importBaseOpsRepoIndex.ts';
export {
  MigrationReaderError,
  __testOnly_validateStableIdentityConflicts,
  validateStableIdentityConflicts,
} from './importBaseOpsValidation.ts';
// Entity ops are emitted as synthetic SQL ops and occupy a later sequence band (see sequenceBands.ts).
export { YAML_SEQUENCE_BASE, YAML_SEQUENCE_STRIDE } from './sequenceBands.ts';

export interface ImportBaseOpsResult {
  imported: number;
  orphaned: number;
}

/**
 * Roll a failed import back (partial imports must never persist): every
 * pre-import `pcd_ops` row of the database (both layers — the final compile's
 * auto-override can mutate user ops) is restored column-for-column, and only the
 * ops/history rows created inside the import's async context are deleted. If the
 * restore itself fails the rows may be a hybrid, so the database is disabled (same
 * signal as a failed cache build) and the original import error still surfaces.
 */
async function rollbackFailedImport(
  databaseId: number,
  snapshot: ReadonlyArray<PcdOp>,
  created: CreatedOpRecord
): Promise<void> {
  try {
    pcdOpsQueries.restoreImportSnapshot(databaseId, snapshot, created);
  } catch (restoreError) {
    let disabled = false;
    try {
      disabled = disableDatabaseInstance(databaseId);
    } catch {
      // Best effort: never let this replace the original import error.
    }
    await logger.error('Failed to roll back base op import', {
      source: 'PCDImporter',
      meta: { databaseId, disabled, error: String(restoreError) },
    });
  }
}

/**
 * Import the repo's base entities, then compile. Holds the per-database writer lock throughout, so a
 * failed import's rollback cannot revert an edit made while it ran.
 */
export function importBaseOps(databaseId: number, pcdPath: string): Promise<ImportBaseOpsResult> {
  return withDatabaseOverrideLock(databaseId, () => importBaseOpsLocked(databaseId, pcdPath));
}

async function importBaseOpsLocked(databaseId: number, pcdPath: string): Promise<ImportBaseOpsResult> {
  const deps = __testOnly_importBaseOpsDeps;
  const migrationReaderResult = await deps.readMigrationEntitySources(pcdPath);

  if (migrationReaderResult.issues.length > 0) {
    throw new MigrationReaderError(pcdPath, migrationReaderResult.issues);
  }

  const migrationCandidates = migrationReaderResult.candidates;
  validateStableIdentityConflicts(migrationCandidates);

  const seenAt = new Date().toISOString();
  let imported = 0;
  let orphaned = 0;

  if (migrationCandidates.length > 0) {
    const repoOpIndex = deps.buildPublishedRepoBaseOpIndex(databaseId);
    const repoOpIdsToRefresh = new Set<number>();

    for (const candidate of migrationCandidates) {
      const matchingRepoOpIds = matchingPublishedRepoBaseOpIds(repoOpIndex, candidate);
      for (const opId of matchingRepoOpIds) {
        repoOpIdsToRefresh.add(opId);
      }
    }

    // Rollback snapshot: every row of this database, both layers, every state.
    // Rows stay published during the import — the writer rewrites them in place
    // by filename, so nothing is orphaned before the single final compile.
    const snapshot = pcdOpsQueries.listByDatabase(databaseId);
    const created: CreatedOpRecord = { opIds: [], historyIds: [], updatedOpIds: [] };

    const importCache = await deps.buildImportCache(pcdPath, databaseId, repoOpIdsToRefresh);
    const registeredCache = deps.getRegisteredCache(databaseId);

    try {
      const sortedCandidates = sortMigrationCandidatesByImportOrder(migrationCandidates);
      const skippedNames = createSkippedEntityNames();
      // Record every op/history row this import's async context inserts (including
      // the final compile's auto-override writes) so a failure deletes exactly those;
      // pre-existing rows are covered by `snapshot`.
      await withOpCreationRecorder(created, async () => {
        await withScopedCache(databaseId, importCache, async () => {
          for (let i = 0; i < sortedCandidates.length; i++) {
            const candidate = sortedCandidates[i];
            const cache = deps.getCache(databaseId);
            if (!cache) {
              throw new Error(`Cache not available while importing migration entity "${candidate.relativePath}"`);
            }

            // Refresh candidates (matching published repo ops) are rewritten in place
            // and must never skip on the stale registered cache. New entities skip when
            // the name already exists in the registered cache (covers user-created
            // entities and base drafts) or in the import cache.
            const isRefresh = matchingPublishedRepoBaseOpIds(repoOpIndex, candidate).length > 0;
            const presenceCache = isRefresh ? cache : (registeredCache ?? cache);
            if (hasBaseEntityByStableIdentity(presenceCache, candidate.stableIdentity)) {
              recordUserHeldSkip(skippedNames, candidate, cache);
              await logger.warn(`Skipping existing base import entity "${candidate.relativePath}"`, {
                source: 'PCDImporter',
                meta: {
                  databaseId,
                  entityType: candidate.entityType,
                  stableIdentity: `${candidate.stableIdentity.key}=${candidate.stableIdentity.value}`,
                },
              });
              continue;
            }

            await deps.withRepoImportWriteContext(
              {
                filenamePrefix: `${ENTITY_OP_FILENAME_PREFIX}${candidate.relativePath}`,
                sequenceStart: YAML_SEQUENCE_BASE + i * YAML_SEQUENCE_STRIDE,
                maxOperations: YAML_SEQUENCE_STRIDE,
                lastSeenInRepoAt: seenAt,
              },
              async () => {
                const result = await candidate.deserialize({
                  databaseId,
                  cache,
                  layer: 'base',
                  data: candidate.portable,
                  // References to entities skipped above because a user entity holds the name are
                  // dropped with a warning rather than failing the import.
                  skippedNames,
                });

                if (!isDeserializeResult(result)) {
                  throw new Error(
                    `Failed to import migration entity "${candidate.relativePath}": invalid deserialize result`
                  );
                }

                if (result.success === false) {
                  const error = result.error ?? 'unknown write failure';
                  throw new Error(`Failed to import migration entity "${candidate.relativePath}": ${error}`);
                }
              }
            );

            imported += 1;
          }
        });

        // Orphan repo base ops that no longer exist upstream BEFORE the final
        // compile so the cache swap reflects removals immediately. Refresh ops
        // rewritten above carry the new seenAt and stay published.
        orphaned = pcdOpsQueries.markBaseOrphaned(databaseId, seenAt);

        // Single full compile after the import completes: user ops are only ever
        // evaluated against the complete refreshed base layer.
        await deps.compile(pcdPath, databaseId);
      });
    } catch (error) {
      await rollbackFailedImport(databaseId, snapshot, created);
      // If the final compile had already swapped the registered cache in (it can throw
      // after setCache, e.g. in auto-override resolution), the swap now diverges from
      // the restored rows. Invalidate so the next read rebuilds instead of serving a
      // stale cache; a mid-import failure never swapped it, so this is a no-op there.
      invalidate(databaseId);
      throw error;
    } finally {
      importCache.close();
    }
  } else {
    orphaned = pcdOpsQueries.markBaseOrphaned(databaseId, seenAt);
  }

  await logger.debug('Imported base ops from repo', {
    source: 'PCDImporter',
    meta: {
      databaseId,
      imported,
      orphaned,
      migrationCandidates: migrationCandidates.length,
    },
  });

  return { imported, orphaned };
}
