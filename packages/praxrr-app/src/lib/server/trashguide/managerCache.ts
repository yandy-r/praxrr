import { logger } from '$logger/logger.ts';
import { type TrashGuideSource, trashGuideSourcesQueries } from '$db/queries/trashGuideSources.ts';
import {
  type TrashGuideEntityCache,
  type TrashGuideEntityCacheInput,
  trashGuideEntityCacheQueries,
} from '$db/queries/trashGuideEntityCache.ts';
import { trashIdMappingsQueries } from '$db/queries/trashIdMappings.ts';
import { getCommits } from '$utils/git/index.ts';
import { discoverTrashGuideFiles } from './fetcher.ts';
import { parseTrashGuideEntities } from './parser.ts';
import { transformTrashGuideEntities, type TrashGuideTransformResult } from './transformer.ts';
import type { TrashGuideParsedEntities, TrashGuideParsedEntity, TrashGuideParseResult } from './types.ts';
import type { TrashGuideSourceEntityCounts, UsableParseResult } from './managerTypes.ts';

export abstract class TrashGuideManagerCache {
  protected abstract toCacheRows(
    sourceId: number,
    entities: readonly TrashGuideParsedEntity[]
  ): Promise<TrashGuideEntityCacheInput[]>;

  protected getEntityCounts(sourceId: number): TrashGuideSourceEntityCounts {
    const counts: TrashGuideSourceEntityCounts = {
      customFormats: 0,
      customFormatGroups: 0,
      qualityProfiles: 0,
      qualitySizes: 0,
      naming: 0,
    };

    const entities = trashGuideEntityCacheQueries.getBySource(sourceId);
    for (const entity of entities) {
      switch (entity.entityType) {
        case 'custom_format':
          counts.customFormats += 1;
          break;
        case 'custom_format_group':
          counts.customFormatGroups += 1;
          break;
        case 'quality_profile':
          counts.qualityProfiles += 1;
          break;
        case 'quality_size':
          counts.qualitySizes += 1;
          break;
        case 'naming':
          counts.naming += 1;
          break;
      }
    }

    return counts;
  }

  protected async backfillMissingCustomFormatGroups(source: TrashGuideSource): Promise<void> {
    const existingGroups = trashGuideEntityCacheQueries.getBySourceAndType(source.id, 'custom_format_group');
    if (existingGroups.length > 0) {
      return;
    }

    let discovery;
    try {
      discovery = await discoverTrashGuideFiles({
        local_path: source.local_path,
        arr_type: source.arr_type,
      });
    } catch (error) {
      await logger.warn('Failed to discover TRaSH files for custom format group backfill', {
        source: 'TrashGuideManager',
        meta: {
          sourceId: source.id,
          arrType: source.arr_type,
          localPath: source.local_path,
          error: error instanceof Error ? error.message : String(error),
        },
      });
      return;
    }

    if (discovery.files_by_entity.custom_format_group.length === 0) {
      return;
    }

    let parsed: TrashGuideParseResult;
    try {
      parsed = await parseTrashGuideEntities({
        arr_type: source.arr_type,
        discovery,
      });
    } catch (error) {
      await logger.warn('Failed to parse TRaSH custom format groups for backfill', {
        source: 'TrashGuideManager',
        meta: {
          sourceId: source.id,
          arrType: source.arr_type,
          error: error instanceof Error ? error.message : String(error),
        },
      });
      return;
    }

    const groups = parsed.entities.custom_format_groups;
    if (groups.length === 0) {
      await logger.warn('TRaSH custom format group backfill found no parseable groups', {
        source: 'TrashGuideManager',
        meta: {
          sourceId: source.id,
          arrType: source.arr_type,
          parseStatus: parsed.status,
          failedFiles: parsed.failed_files,
        },
      });
      return;
    }

    const cacheRows = await this.toCacheRows(source.id, groups);
    trashGuideEntityCacheQueries.upsertMany(cacheRows);
    trashIdMappingsQueries.upsertMany(
      groups.map((group) => ({
        sourceId: source.id,
        arrType: source.arr_type,
        entityType: 'custom_format_group',
        trashId: group.trash_id,
        entityName: group.name,
      }))
    );

    await logger.info('Backfilled missing TRaSH custom format groups', {
      source: 'TrashGuideManager',
      meta: {
        sourceId: source.id,
        arrType: source.arr_type,
        groupCount: groups.length,
      },
    });
  }

  /**
   * Persist a usable (non-failed) parse.
   *
   * `retainPrior`: for a partial parse of the SAME repository, keep prior cache entities whose file
   * failed to parse so they are neither deleted nor reported upstream_deleted. Callers that swap the
   * repository (link, updateSource re-clone) pass false: old rows belong to different content.
   */
  protected async persistSourceSyncData(
    source: TrashGuideSource,
    parsed: UsableParseResult,
    options: { retainPrior: boolean }
  ): Promise<TrashGuideTransformResult> {
    let effectiveParsed: UsableParseResult = parsed;
    if (parsed.status === 'partial') {
      const merge = options.retainPrior
        ? await this.mergeRetainedEntities(source, parsed)
        : { parsed, retainedEntities: 0, undecodableRows: 0 };
      effectiveParsed = merge.parsed;
      if (merge.undecodableRows > 0) {
        await logger.warn('TRaSH source parse partial; failed to decode retained cache entities', {
          source: 'TrashGuideManager',
          meta: { sourceId: source.id, failedFiles: parsed.failed_files, undecodableRows: merge.undecodableRows },
        });
      }
      await logger.warn('TRaSH source parse partial; retained previous entities for failed files', {
        source: 'TrashGuideManager',
        meta: {
          sourceId: source.id,
          failedFiles: parsed.failed_files,
          retainedEntities: merge.retainedEntities,
        },
      });
    }

    const existingMappings = trashIdMappingsQueries.getBySource(source.id, source.arr_type);
    const transformed = transformTrashGuideEntities({
      sourceId: source.id,
      arrType: source.arr_type,
      parsed: effectiveParsed,
      existingMappings,
    });

    const cacheRows = await this.toCacheRows(source.id, effectiveParsed.ordered_entities);
    trashGuideEntityCacheQueries.replaceSourceCache(source.id, cacheRows);
    trashIdMappingsQueries.replaceSourceMappings(source.id, source.arr_type, transformed.mappingWrites);
    trashGuideSourcesQueries.updateSyncMetadata(source.id, {
      lastSyncedAt: new Date().toISOString(),
      lastCommitHash: await this.getCurrentCommitHash(source.local_path),
    });

    return transformed;
  }

  /**
   * Build the parse result a partial sync persists: freshly parsed entities plus the prior cache
   * entities whose file failed to parse this run. Retention is keyed on the issue file_path (repo
   * relative, matching the cache row filePath) and skipped when the same identity re-parsed from
   * another file. Cached rows are validated against their row identity/source before reuse.
   * Buckets and ordered_entities are kept consistent so downstream consumers of either shape see
   * the same merged entity set.
   */
  private async mergeRetainedEntities(
    source: TrashGuideSource,
    parsed: UsableParseResult
  ): Promise<{ parsed: UsableParseResult; retainedEntities: number; undecodableRows: number }> {
    const failedFiles = new Set(parsed.issues.map((issue) => issue.file_path));
    const parsedIdentities = new Set(
      parsed.ordered_entities.map((entity) => `${entity.entity_type}:${entity.trash_id}`)
    );

    const retained: TrashGuideParsedEntity[] = [];
    let undecodableRows = 0;
    for (const row of trashGuideEntityCacheQueries.getBySource(source.id)) {
      if (!failedFiles.has(row.filePath)) {
        continue;
      }
      if (parsedIdentities.has(`${row.entityType}:${row.trashId}`)) {
        continue;
      }
      const entity = decodeCachedEntity(row, source.arr_type);
      if (entity === null) {
        undecodableRows += 1;
        continue;
      }
      retained.push(entity);
    }

    if (retained.length === 0) {
      return { parsed, retainedEntities: 0, undecodableRows };
    }

    const entities: TrashGuideParsedEntities = {
      custom_formats: [...parsed.entities.custom_formats, ...retained.filter((e) => e.entity_type === 'custom_format')],
      custom_format_groups: [
        ...parsed.entities.custom_format_groups,
        ...retained.filter((e) => e.entity_type === 'custom_format_group'),
      ],
      quality_profiles: [
        ...parsed.entities.quality_profiles,
        ...retained.filter((e) => e.entity_type === 'quality_profile'),
      ],
      quality_sizes: [...parsed.entities.quality_sizes, ...retained.filter((e) => e.entity_type === 'quality_size')],
      naming: [...parsed.entities.naming, ...retained.filter((e) => e.entity_type === 'naming')],
    };

    return {
      parsed: { ...parsed, entities, ordered_entities: [...parsed.ordered_entities, ...retained] },
      retainedEntities: retained.length,
      undecodableRows,
    };
  }

  private async getCurrentCommitHash(localPath: string): Promise<string | null> {
    try {
      const commits = await getCommits(localPath, 1, 'HEAD');
      return commits[0]?.hash ?? null;
    } catch (error) {
      await logger.warn('Failed to retrieve TRaSH source commit hash', {
        source: 'TrashGuideManager',
        meta: {
          localPath,
          error: error instanceof Error ? error.message : String(error),
        },
      });
      return null;
    }
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Per-type structural check of the fields the transformer iterates, so a corrupt row cannot crash a sync. */
function hasRequiredShape(entity: Record<string, unknown>): boolean {
  switch (entity.entity_type) {
    case 'custom_format':
      return Array.isArray(entity.specifications) && isPlainObject(entity.scores);
    case 'custom_format_group':
      return (
        Array.isArray(entity.custom_formats) &&
        isPlainObject(entity.quality_profiles) &&
        isPlainObject(entity.quality_profiles.include)
      );
    case 'quality_profile':
      return Array.isArray(entity.items) && Array.isArray(entity.format_items);
    case 'quality_size':
      return Array.isArray(entity.qualities);
    case 'naming':
      return isPlainObject(entity.templates);
    default:
      return false;
  }
}

/** Decode a cached entity row, rejecting rows whose payload disagrees with the row identity or shape. */
function decodeCachedEntity(row: TrashGuideEntityCache, arrType: string): TrashGuideParsedEntity | null {
  let value: unknown;
  try {
    value = JSON.parse(row.jsonData);
  } catch {
    return null;
  }
  if (!isPlainObject(value)) {
    return null;
  }
  if (
    value.entity_type !== row.entityType ||
    value.trash_id !== row.trashId ||
    value.arr_type !== arrType ||
    value.file_path !== row.filePath ||
    typeof value.name !== 'string' ||
    !hasRequiredShape(value)
  ) {
    return null;
  }
  return value as unknown as TrashGuideParsedEntity;
}
