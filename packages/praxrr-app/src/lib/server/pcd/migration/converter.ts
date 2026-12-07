import type { PCDCache } from '#pcd/database/cache.ts';
import type { EntityType } from '#shared/pcd/portable.ts';
import {
  serializeCustomFormat,
  serializeDelayProfile,
  serializeLidarrMetadataProfile,
  serializeLidarrMediaSettings,
  serializeLidarrNaming,
  serializeLidarrQualityDefinitions,
  serializeQualityProfile,
  serializeRadarrMediaSettings,
  serializeRadarrNaming,
  serializeRadarrQualityDefinitions,
  serializeRegularExpression,
  serializeSonarrMediaSettings,
  serializeSonarrNaming,
  serializeSonarrQualityDefinitions,
} from '#pcd/entities/serialize.ts';

type SerializableRecord = Readonly<Record<string, unknown>>;

type PortableEntitySerializer = (cache: PCDCache, name: string) => Promise<unknown>;

export const ENTITY_DIRECTORY_BY_TYPE: Readonly<Record<EntityType, string>> = {
  regular_expression: 'regular-expressions',
  custom_format: 'custom-formats',
  quality_profile: 'quality-profiles',
  delay_profile: 'delay-profiles',
  radarr_naming: 'media-management/radarr-naming',
  sonarr_naming: 'media-management/sonarr-naming',
  lidarr_naming: 'media-management/lidarr-naming',
  radarr_media_settings: 'media-management/radarr-media-settings',
  sonarr_media_settings: 'media-management/sonarr-media-settings',
  lidarr_media_settings: 'media-management/lidarr-media-settings',
  radarr_quality_definitions: 'media-management/radarr-quality-definitions',
  sonarr_quality_definitions: 'media-management/sonarr-quality-definitions',
  lidarr_quality_definitions: 'media-management/lidarr-quality-definitions',
  lidarr_metadata_profile: 'metadata-profiles/lidarr',
} as const;

const ENTITY_SERIALIZERS: Readonly<Record<EntityType, PortableEntitySerializer>> = {
  regular_expression: serializeRegularExpression,
  custom_format: serializeCustomFormat,
  quality_profile: serializeQualityProfile,
  delay_profile: serializeDelayProfile,
  radarr_naming: serializeRadarrNaming,
  sonarr_naming: serializeSonarrNaming,
  lidarr_naming: serializeLidarrNaming,
  radarr_media_settings: serializeRadarrMediaSettings,
  sonarr_media_settings: serializeSonarrMediaSettings,
  lidarr_media_settings: serializeLidarrMediaSettings,
  radarr_quality_definitions: serializeRadarrQualityDefinitions,
  sonarr_quality_definitions: serializeSonarrQualityDefinitions,
  lidarr_quality_definitions: serializeLidarrQualityDefinitions,
  lidarr_metadata_profile: serializeLidarrMetadataProfile,
} as const;

/**
 * Serialize one entity to its portable payload. Fails fast on an unknown entity type
 * (no sibling-Arr fallback) or a non-object serializer result.
 */
export async function serializeEntityPortable(
  entityType: EntityType,
  cache: PCDCache,
  name: string
): Promise<SerializableRecord> {
  if (!Object.hasOwn(ENTITY_SERIALIZERS, entityType)) {
    throw new Error(`No portable serializer for entity type "${entityType}"`);
  }
  const payload = await ENTITY_SERIALIZERS[entityType](cache, name);
  if (!isPortablePayload(payload)) {
    throw new Error('Serializer did not return a portable object payload');
  }
  return payload;
}

function isPortablePayload(value: unknown): value is SerializableRecord {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  return true;
}
