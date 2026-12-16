/**
 * PCD Operation Writer (DB-first)
 * Writes operations to pcd_ops instead of filesystem layers.
 */

import { databaseInstancesQueries } from '#db/queries/databaseInstances.ts';
import { buildContentHash, pcdOpsQueries } from '#db/queries/pcdOps.ts';
import { logger } from '#logger/logger.ts';
import { compiledQueryToSql } from '../utils/sql.ts';
import { compile } from '../database/compiler.ts';
import { withDatabaseOverrideLock } from '../core/databaseLock.ts';
import { getCache } from '../database/registry.ts';
import type { OperationMetadata, OperationType, WriteOptions, WriteResult } from '../core/types.ts';
import { uuid } from '#shared/utils/uuid.ts';
import { currentUserOpActionId } from './actionContext.ts';
import { consumeRepoImportIdentity, consumeRepoImportIdentityPreview, currentWriteContext } from './writerContext.ts';
import {
  buildMetadataJson,
  normalizeSql,
  serializeMigrationSqlOperation,
  type WriteSqlOperationsOptions,
} from './writerSerialize.ts';
import { runValueGuardGate } from './writerValueGuard.ts';
import { cancelOutCreate } from './writerCancelOut.ts';
import { supersedePriorUserOps } from './writerSupersede.ts';
import { withProfileOrigin } from './writerProfileOrigin.ts';

export {
  type CapturedBaseOp,
  withBaseOpCapture,
  withDeferredBaseCompile,
  withDeferredCompile,
  withRepoImportWriteContext,
} from './writerContext.ts';

/**
 * Write operations to a PCD layer in the database
 *
 * For base layer:
 *   - repo source: inserts a published base op (origin=base, state=published, source=repo)
 *   - local source: inserts a draft base op (origin=base, state=draft, source=local)
 * For user layer: inserts a published user op (origin=user, state=published)
 */
function writeOperationsFromSqlOperations(options: WriteSqlOperationsOptions): Promise<WriteResult> {
  // Serialize with the other per-database writers (sync, bundle import, override, revert,
  // re-enable); re-entrant, so a write issued from inside one of them passes straight through.
  return withDatabaseOverrideLock(options.databaseId, () => writeOperationsFromSqlOperationsLocked(options));
}

async function writeOperationsFromSqlOperationsLocked(options: WriteSqlOperationsOptions): Promise<WriteResult> {
  const { databaseId, layer, description } = options;
  const operations = options.operations;
  if (!operations || operations.length === 0) {
    return { success: false, error: 'No SQL operations provided' };
  }

  const actionId = layer === 'user' ? (currentUserOpActionId() ?? uuid()) : null;

  try {
    const instance = databaseInstancesQueries.getById(databaseId);
    if (!instance) {
      throw new Error(`Cannot write operations for missing database instance ${databaseId}`);
    }

    const context = currentWriteContext();
    const source =
      layer === 'base' && context?.allowBaseImport === true && context?.source === 'repo'
        ? 'repo'
        : (options.source ?? context?.source ?? 'local');
    const hasPersonalAccessToken = !!instance.has_personal_access_token || !!instance.personal_access_token;
    const allowBaseImportBypass = context?.allowBaseImport === true && source === 'repo';
    if (layer === 'base' && (!hasPersonalAccessToken || instance.local_ops_enabled) && !allowBaseImportBypass) {
      return {
        success: false,
        error: 'Base layer requires a personal access token and local ops must be disabled',
      };
    }

    const sqlStatements = operations.map((operation) => normalizeSql(operation.sql));
    const fastPathRepoImport = layer === 'base' && source === 'repo' && !!context?.repoImport;
    const deferCompile = context?.deferCompile === true;
    const baseReplay = context?.baseReplay;
    if (baseReplay && layer !== 'base') {
      throw new Error('A deferred base-layer apply only accepts base-layer writes');
    }

    const cache = getCache(databaseId);
    if (cache) {
      const validation = cache.validateSql(sqlStatements);
      if (!validation.valid) {
        await logger.error('Operation validation failed - refusing to write', {
          source: 'PCDWriter',
          meta: {
            databaseId,
            layer,
            description,
            error: validation.error,
            queries: sqlStatements,
          },
        });
        return {
          success: false,
          error: `Validation failed: ${validation.error}`,
        };
      }
    } else {
      await logger.warn('No cache available for validation - proceeding without validation', {
        source: 'PCDWriter',
        meta: { databaseId, description },
      });
    }

    if (options.runValueGuardGate) {
      const gateResult = runValueGuardGate(databaseId, layer, operations, actionId);
      if (!gateResult.ok) {
        return {
          success: false,
          error: gateResult.error,
        };
      }
    }

    let lastOpId: number | null = null;
    const captureTarget = context?.capture;
    if (captureTarget) {
      // Capture mode accepts exactly repo-import base writes with an import identity and a
      // built scoped cache; anything else would fall through to the persisting paths, so refuse
      // it before the loop touches the app DB.
      const cacheRawDb = cache?.getRawDb();
      const captureEligible =
        layer === 'base' &&
        source === 'repo' &&
        operations.every((operation) => consumeRepoImportIdentityPreview(operation) !== null) &&
        !!cacheRawDb;
      if (!captureEligible) {
        await logger.error('Refusing non-capturable write inside withBaseOpCapture', {
          source: 'PCDWriter',
          meta: { databaseId, layer, source, operationCount: operations.length },
        });
        throw new Error(
          `writeOperationsFromSqlOperations: capture mode only supports repo-import base writes (layer=${layer}, source=${String(source)})`
        );
      }
    }

    for (const rawOperation of operations) {
      const operation =
        layer === 'user'
          ? { ...rawOperation, metadata: withProfileOrigin(rawOperation.metadata, cache) }
          : rawOperation;
      const { sql, metadataJson, desiredStateJson } = serializeMigrationSqlOperation(operation, actionId);
      const importIdentity = consumeRepoImportIdentity(layer, source);

      if (captureTarget && layer === 'base' && source === 'repo' && importIdentity) {
        // Capture mode: keep the op in memory only (no pcd_ops write, no cancel-out, no logging)
        // and apply it to the scoped cache exactly as the persisting fast path would. The scoped
        // cache was validated before the loop; getRawDb() only returns null before bootstrap.
        captureTarget.push({
          filename: importIdentity.filename,
          sequence: importIdentity.sequence,
          sql,
          metadataJson,
          desiredStateJson,
        });
        cache!.getRawDb()!.exec(sql);
        continue;
      }

      if (
        operation.metadata &&
        (await cancelOutCreate(databaseId, layer, operation.metadata, operation.desiredState))
      ) {
        // The cancelled-out op never lands in pcd_ops, so the deferred/final recompile would never
        // replay its DELETE. Apply the delete to the live cache now so a mid-sequence refetch sees
        // the row gone.
        if (baseReplay) {
          // The dropped create sits below later drafts, tweaks and user ops: replay without it.
          await baseReplay.rebuild();
        } else if ((fastPathRepoImport || deferCompile) && cache) {
          const rawDb = cache.getRawDb();
          if (rawDb) rawDb.exec(operation.sql);
        }
        continue;
      }

      const contentHash = await buildContentHash(sql, metadataJson);
      let opId: number;
      if (layer === 'base' && source === 'repo' && importIdentity) {
        const existing = pcdOpsQueries.getBaseByFilename(databaseId, importIdentity.filename);
        if (existing) {
          pcdOpsQueries.update(existing.id, {
            state: 'published',
            source: 'repo',
            filename: importIdentity.filename,
            opNumber: importIdentity.opNumber,
            sequence: importIdentity.sequence,
            sql,
            metadata: metadataJson,
            desiredState: desiredStateJson,
            contentHash,
            lastSeenInRepoAt: importIdentity.lastSeenInRepoAt,
          });
          opId = existing.id;
        } else {
          opId = pcdOpsQueries.create({
            databaseId,
            origin: 'base',
            state: 'published',
            source: 'repo',
            filename: importIdentity.filename,
            opNumber: importIdentity.opNumber,
            sequence: importIdentity.sequence,
            sql,
            metadata: metadataJson,
            desiredState: desiredStateJson,
            contentHash,
            lastSeenInRepoAt: importIdentity.lastSeenInRepoAt,
          });
        }
      } else {
        opId = pcdOpsQueries.create({
          databaseId,
          origin: layer === 'base' ? 'base' : 'user',
          state: layer === 'base' ? (source === 'repo' ? 'published' : 'draft') : 'published',
          source,
          sql,
          metadata: metadataJson,
          desiredState: desiredStateJson,
          contentHash,
        });
      }
      lastOpId = opId;

      const opType = operation.metadata?.operation ?? 'write';
      const entity = operation.metadata?.entity?.replace(/_/g, ' ') ?? 'operation';
      const entityName = operation.metadata?.name ?? '';
      const message = `${opType.charAt(0).toUpperCase() + opType.slice(1)} ${entity} "${entityName}" in ${layer} layer`;

      if (operation.metadata?.operation === 'create' || operation.metadata?.operation === 'delete') {
        await logger.info(message, {
          source: 'PCDWriter',
          meta: {
            databaseId,
            opId,
            layer,
            entity: operation.metadata.entity,
            name: operation.metadata.name,
          },
        });
      }

      if (
        layer === 'user' &&
        operation.metadata &&
        (operation.metadata.operation === 'update' || operation.metadata.operation === 'delete')
      ) {
        await supersedePriorUserOps(databaseId, opId, operation.metadata, operation.desiredState);
      }

      if (baseReplay) {
        await baseReplay.appendDraft(opId, sql);
      } else if ((fastPathRepoImport || deferCompile) && cache) {
        const rawDb = cache.getRawDb();
        if (!rawDb) {
          throw new Error('Cache not built for repo import fast-path apply');
        }

        rawDb.exec(sql);
      }
    }

    if (fastPathRepoImport || deferCompile) {
      await logger.debug('Skipped full cache recompile for repo import write', {
        source: 'PCDWriter',
        meta: { databaseId },
      });
    } else {
      await compile(instance.local_path, instance.id);

      await logger.debug('Cache recompiled after write', {
        source: 'PCDWriter',
        meta: { databaseId },
      });
    }

    return {
      success: true,
      filepath: lastOpId ? `pcd_ops:${lastOpId}` : undefined,
    };
  } catch (error) {
    await logger.error('Failed to write operation', {
      source: 'PCDWriter',
      meta: {
        error: String(error),
        databaseId,
        layer,
        description,
        source: options.source,
      },
    });
    throw error;
  }
}

export function writeOperation(options: WriteOptions): Promise<WriteResult> {
  const sqlContent = options.queries.map(compiledQueryToSql).join(';\n\n');
  return writeOperationsFromSqlOperations({
    databaseId: options.databaseId,
    layer: options.layer,
    description: options.description,
    operations: [
      {
        sql: `${sqlContent};`,
        metadata: options.metadata,
        desiredState: options.desiredState,
      },
    ],
    source: 'local',
    runValueGuardGate: false,
  });
}

export function writeOperationsFromSql(options: WriteSqlOperationsOptions): Promise<WriteResult> {
  return writeOperationsFromSqlOperations({
    ...options,
    source: options.source ?? 'import',
    runValueGuardGate: true,
  });
}

/**
 * Check if a database instance can write to the base layer
 */
export function canWriteToBase(databaseId: number): boolean {
  const instance = databaseInstancesQueries.getById(databaseId);
  return (!!instance?.has_personal_access_token || !!instance?.personal_access_token) && !instance?.local_ops_enabled;
}

// Re-export types for convenience
export const __testOnly = { runValueGuardGate, supersedePriorUserOps, buildMetadataJson };

export type { OperationMetadata, OperationType, WriteOptions, WriteResult };
