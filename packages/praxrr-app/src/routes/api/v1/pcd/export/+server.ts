import { json } from '@sveltejs/kit';
import type { RequestHandler } from '@sveltejs/kit';
import { pcdManager } from '#pcd/index.ts';
import {
  ENTITY_TYPES,
  type EntityType,
  type PortableEntityData,
  PORTABLE_MIGRATION_MIN_VERSION,
  PORTABLE_MIGRATION_SOURCE_EXPORT,
} from '#shared/pcd/portable.ts';
import { BundleExportLimitError, exportBundle, isReaderNotFoundMessage, type PCDCache } from '#pcd/index.ts';
import * as serialize from '#pcd/entities/serialize.ts';
import { internalErrorResponse } from '#http/internalError.ts';
import { parsePositiveInteger } from '#http/params.ts';

/**
 * Mapping of portable entity serializers used during export.
 *
 * @remarks
 * Each serializer receives a cache handle and an entity name, returning a portable payload.
 * This object is intentionally shared across all supported entity types so
 * `serializeEntity()` can stay exhaustive and type-safe.
 */
export const _serializeDependencies = {
  serializeDelayProfile: serialize.serializeDelayProfile,
  serializeRegularExpression: serialize.serializeRegularExpression,
  serializeCustomFormat: serialize.serializeCustomFormat,
  serializeQualityProfile: serialize.serializeQualityProfile,
  serializeRadarrNaming: serialize.serializeRadarrNaming,
  serializeSonarrNaming: serialize.serializeSonarrNaming,
  serializeLidarrNaming: serialize.serializeLidarrNaming,
  serializeRadarrMediaSettings: serialize.serializeRadarrMediaSettings,
  serializeSonarrMediaSettings: serialize.serializeSonarrMediaSettings,
  serializeLidarrMediaSettings: serialize.serializeLidarrMediaSettings,
  serializeRadarrQualityDefinitions: serialize.serializeRadarrQualityDefinitions,
  serializeSonarrQualityDefinitions: serialize.serializeSonarrQualityDefinitions,
  serializeLidarrQualityDefinitions: serialize.serializeLidarrQualityDefinitions,
  serializeLidarrMetadataProfile: serialize.serializeLidarrMetadataProfile,
} as const;

const VALID_ENTITY_TYPES: ReadonlySet<string> = new Set(ENTITY_TYPES);

/** Fixed, user-safe body text for an unexpected export failure; raw detail is logged only. */
const EXPORT_FAILED_MESSAGE = 'Export failed';

/**
 * GET /api/v1/pcd/export
 *
 * Export portable PCD entities for migration/import workflows.
 *
 * Query params:
 * - databaseId: target PCD database ID (required)
 * - entityType: portable entity type (required)
 * - name: entity name (required); repeat to export several entities of the same type
 * - includeDependencies: `true` also exports referenced custom formats / regular expressions
 * - format: `json` (default) or `bundle`
 *
 * Response: the legacy `{ entityType, data, migration }` shape iff exactly one `name` is given and
 * neither `includeDependencies=true` nor `format=bundle` is set; otherwise `{ bundle }`.
 */
export const GET: RequestHandler = async ({ url }) => {
  const databaseIdParam = url.searchParams.get('databaseId');
  const entityType = url.searchParams.get('entityType');
  const names = url.searchParams.getAll('name');

  if (!databaseIdParam || !entityType || names.length === 0 || names.some((name) => name.length === 0)) {
    return json({ error: 'Missing required parameters: databaseId, entityType, name' }, { status: 400 });
  }

  const databaseIdResult = parsePositiveInteger(databaseIdParam, 'databaseId');
  if ('error' in databaseIdResult) {
    return json({ error: 'Invalid databaseId' }, { status: 400 });
  }
  const databaseId = databaseIdResult.value;

  if (!VALID_ENTITY_TYPES.has(entityType)) {
    return json({ error: `Invalid entityType: ${entityType}` }, { status: 400 });
  }

  const includeDependenciesParam = url.searchParams.get('includeDependencies');
  if (
    includeDependenciesParam !== null &&
    includeDependenciesParam !== 'true' &&
    includeDependenciesParam !== 'false'
  ) {
    return json({ error: 'Invalid includeDependencies: expected true or false' }, { status: 400 });
  }
  const includeDependencies = includeDependenciesParam === 'true';

  const format = url.searchParams.get('format') ?? 'json';
  if (format !== 'json' && format !== 'bundle') {
    return json({ error: `Invalid format: ${format}` }, { status: 400 });
  }

  const cache = pcdManager.getCache(databaseId);
  if (!cache) {
    return json({ error: 'Database cache not available' }, { status: 500 });
  }

  const legacyShape = names.length === 1 && !includeDependencies && format === 'json';

  try {
    if (legacyShape) {
      const data = await serializeEntity(cache, entityType as EntityType, names[0]);
      return json({
        entityType,
        data,
        migration: {
          source: PORTABLE_MIGRATION_SOURCE_EXPORT,
          format: 'json',
          version: PORTABLE_MIGRATION_MIN_VERSION,
        },
      });
    }

    const exported = await exportBundle(databaseId, entityType as EntityType, names, includeDependencies);
    if (exported.truncated) {
      return json(
        { error: 'Bundle export truncated: the dependency walk reached its entity cap; export fewer entities' },
        { status: 400 }
      );
    }
    return json({
      bundle: exported.bundle,
      ...(exported.missing.length > 0 ? { missingReferences: exported.missing } : {}),
    });
  } catch (err) {
    if (err instanceof BundleExportLimitError) {
      return json({ error: err.message }, { status: 400 });
    }
    if (err instanceof Error && names.some((name) => isReaderNotFoundMessage(err.message, name))) {
      return json({ error: err.message }, { status: 404 });
    }
    return await internalErrorResponse(err, {
      message: EXPORT_FAILED_MESSAGE,
      code: 'export_failed',
      source: 'PCDExport',
      logMessage: 'PCD export failed',
      meta: { databaseId, entityType, nameCount: names.length, includeDependencies, format },
    });
  }
};

async function serializeEntity(cache: PCDCache, entityType: EntityType, name: string): Promise<PortableEntityData> {
  switch (entityType) {
    case 'delay_profile':
      return _serializeDependencies.serializeDelayProfile(cache, name);
    case 'regular_expression':
      return _serializeDependencies.serializeRegularExpression(cache, name);
    case 'custom_format':
      return _serializeDependencies.serializeCustomFormat(cache, name);
    case 'quality_profile':
      return _serializeDependencies.serializeQualityProfile(cache, name);
    case 'radarr_naming':
      return _serializeDependencies.serializeRadarrNaming(cache, name);
    case 'sonarr_naming':
      return _serializeDependencies.serializeSonarrNaming(cache, name);
    case 'lidarr_naming':
      return _serializeDependencies.serializeLidarrNaming(cache, name);
    case 'radarr_media_settings':
      return _serializeDependencies.serializeRadarrMediaSettings(cache, name);
    case 'sonarr_media_settings':
      return _serializeDependencies.serializeSonarrMediaSettings(cache, name);
    case 'lidarr_media_settings':
      return _serializeDependencies.serializeLidarrMediaSettings(cache, name);
    case 'radarr_quality_definitions':
      return _serializeDependencies.serializeRadarrQualityDefinitions(cache, name);
    case 'sonarr_quality_definitions':
      return _serializeDependencies.serializeSonarrQualityDefinitions(cache, name);
    case 'lidarr_quality_definitions':
      return _serializeDependencies.serializeLidarrQualityDefinitions(cache, name);
    case 'lidarr_metadata_profile':
      return _serializeDependencies.serializeLidarrMetadataProfile(cache, name);

    default: {
      const exhaustive: never = entityType;
      throw new Error(`Unsupported entity type: ${exhaustive}`);
    }
  }
}
