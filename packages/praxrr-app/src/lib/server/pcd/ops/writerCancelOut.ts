/**
 * PCD writer cancel-out: a local delete drops its matching unpublished local create.
 */

import { pcdOpsQueries } from '#db/queries/pcdOps.ts';
import type { PcdOpOrigin } from '#db/queries/pcdOps.ts';
import { logger } from '#logger/logger.ts';
import type { OperationMetadata } from '../core/types.ts';
import { type ParsedMetadata, parseDesired } from './writerSupersede.ts';

export async function cancelOutCreate(
  databaseId: number,
  origin: PcdOpOrigin,
  metadata: OperationMetadata,
  desiredState?: Record<string, unknown> | null
): Promise<boolean> {
  if (metadata.operation !== 'delete') {
    return false;
  }

  const candidates = pcdOpsQueries.listByDatabaseAndOrigin(databaseId, origin, {
    source: 'local',
    states: ['published', 'draft'],
  });

  async function hasDependentOps(
    createdOpId: number,
    createdMeta: ParsedMetadata,
    createdStableKey: { key?: string; value?: string } | undefined
  ): Promise<boolean> {
    for (const op of candidates) {
      if (op.id <= createdOpId) continue;
      if (!op.metadata) continue;

      let parsed: ParsedMetadata;
      try {
        parsed = JSON.parse(op.metadata) as ParsedMetadata;
      } catch (error) {
        await logger.debug('Failed to parse operation metadata while checking cancel-out dependencies', {
          source: 'PCDWriter',
          meta: {
            databaseId,
            operationId: op.id,
            metadata: op.metadata,
            error: String(error),
          },
        });
        continue;
      }

      const opStableKey = parsed.stable_key;
      if (
        createdStableKey?.key &&
        opStableKey?.key === createdStableKey.key &&
        opStableKey?.value === createdStableKey.value
      ) {
        return true;
      }

      if (
        createdMeta.entity &&
        createdMeta.name &&
        parsed.entity === createdMeta.entity &&
        parsed.name === createdMeta.name
      ) {
        return true;
      }

      if (createdMeta.entity === 'test_entity' && createdStableKey?.value) {
        const [entityType, entityTmdbIdRaw] = createdStableKey.value.split(':');
        const entityTmdbId = Number(entityTmdbIdRaw);
        if (!entityType || Number.isNaN(entityTmdbId)) {
          continue;
        }

        if (parsed.entity === 'test_release') {
          if (opStableKey?.value && opStableKey.value.startsWith(`${entityType}:${entityTmdbId}:`)) {
            return true;
          }

          if (op.desired_state) {
            try {
              const desired = JSON.parse(op.desired_state) as {
                entity_type?: string;
                entity_tmdb_id?: number;
              };
              if (desired.entity_type === entityType && desired.entity_tmdb_id === entityTmdbId) {
                return true;
              }
            } catch (error) {
              await logger.debug('Failed to parse desired state while checking cancel-out dependencies', {
                source: 'PCDWriter',
                meta: {
                  databaseId,
                  operationId: op.id,
                  desiredState: op.desired_state,
                  error: String(error),
                },
              });
            }
          }
        }
      }
    }

    return false;
  }

  for (let i = candidates.length - 1; i >= 0; i--) {
    const candidate = candidates[i];
    if (!candidate.metadata) continue;

    let parsed: ParsedMetadata;
    try {
      parsed = JSON.parse(candidate.metadata) as ParsedMetadata;
    } catch (error) {
      await logger.debug('Failed to parse candidate operation metadata while checking cancel-out', {
        source: 'PCDWriter',
        meta: {
          databaseId,
          operationId: candidate.id,
          metadata: candidate.metadata,
          error: String(error),
        },
      });
      continue;
    }

    if (parsed.operation === 'create' && parsed.entity === metadata.entity && parsed.name === metadata.name) {
      // Custom-format tests share the CF's entity/name metadata; a delete must only cancel out the
      // create of the exact same test (title + type), not a sibling test written by the same bundle.
      if (metadata.entity === 'custom_format') {
        // Test ops share the CF's entity/name metadata; compare desired_state so a delete only
        // cancels out the exact test it targets.
        const deleteTestTitle = typeof desiredState?.test_title === 'string' ? desiredState.test_title : undefined;
        const deleteTestType = typeof desiredState?.test_type === 'string' ? desiredState.test_type : undefined;
        const createDesired = parseDesired(candidate.desired_state);
        const createTestTitle = typeof createDesired?.test_title === 'string' ? createDesired.test_title : undefined;
        const createTestType = typeof createDesired?.test_type === 'string' ? createDesired.test_type : undefined;
        if (
          deleteTestTitle !== undefined &&
          createTestTitle !== undefined &&
          (deleteTestTitle.toLowerCase() !== createTestTitle.toLowerCase() || deleteTestType !== createTestType)
        ) {
          continue;
        }
      }
      if (await hasDependentOps(candidate.id, parsed, parsed.stable_key)) {
        return false;
      }
      pcdOpsQueries.update(candidate.id, { state: 'dropped' });
      await logger.info('Cancelled out local create operation with delete', {
        source: 'PCDWriter',
        meta: {
          databaseId,
          opId: candidate.id,
          entity: metadata.entity,
          name: metadata.name,
        },
      });
      return true;
    }
  }

  return false;
}
