import type { OperationLayer, PCDCache } from '#pcd/index.ts';
import type {
  EntityType,
  PortableCustomFormat,
  PortableDelayProfile,
  PortableQualityProfile,
  PortableRegularExpression,
  PortableLidarrMediaSettings,
  PortableLidarrNaming,
  PortableLidarrQualityDefinitions,
  PortableMediaSettings,
  PortableQualityDefinitions,
  PortableRadarrNaming,
  PortableSonarrNaming,
  PortableLidarrMetadataProfile,
} from '#shared/pcd/portable.ts';
import * as deserialize from '#pcd/entities/deserialize.ts';
import { createLidarrNaming } from '#pcd/entities/mediaManagement/naming/create.ts';

/**
 * Mapping of portable entity deserializers used during import.
 *
 * @remarks
 * Each deserializer validates and materializes the portable payload for the target
 * entity type. This map centralizes type-specific conversion paths for easy extension.
 */
export const _deserializeDependencies = {
  deserializeDelayProfile: deserialize.deserializeDelayProfile,
  deserializeRegularExpression: deserialize.deserializeRegularExpression,
  deserializeCustomFormat: deserialize.deserializeCustomFormat,
  deserializeQualityProfile: deserialize.deserializeQualityProfile,
  deserializeRadarrNaming: deserialize.deserializeRadarrNaming,
  deserializeSonarrNaming: deserialize.deserializeSonarrNaming,
  deserializeLidarrMediaSettings: deserialize.deserializeLidarrMediaSettings,
  deserializeRadarrMediaSettings: deserialize.deserializeRadarrMediaSettings,
  deserializeSonarrMediaSettings: deserialize.deserializeSonarrMediaSettings,
  deserializeRadarrQualityDefinitions: deserialize.deserializeRadarrQualityDefinitions,
  deserializeSonarrQualityDefinitions: deserialize.deserializeSonarrQualityDefinitions,
  deserializeLidarrQualityDefinitions: deserialize.deserializeLidarrQualityDefinitions,
  deserializeLidarrMetadataProfile: deserialize.deserializeLidarrMetadataProfile,
} as const;

export interface DeserializeArgs {
  databaseId: number;
  cache: PCDCache;
  layer: OperationLayer;
  entityType: EntityType;
  data: Record<string, unknown>;
}

export async function deserializeEntity({ databaseId, cache, layer, entityType, data }: DeserializeArgs) {
  const opts = { databaseId, cache, layer };

  switch (entityType) {
    case 'delay_profile':
      return _deserializeDependencies.deserializeDelayProfile({
        ...opts,
        portable: data as unknown as PortableDelayProfile,
      });
    case 'regular_expression':
      return _deserializeDependencies.deserializeRegularExpression({
        ...opts,
        portable: data as unknown as PortableRegularExpression,
      });
    case 'custom_format':
      return _deserializeDependencies.deserializeCustomFormat({
        ...opts,
        portable: data as unknown as PortableCustomFormat,
      });
    case 'quality_profile':
      return _deserializeDependencies.deserializeQualityProfile({
        ...opts,
        portable: data as unknown as PortableQualityProfile,
      });
    case 'radarr_naming':
      return _deserializeDependencies.deserializeRadarrNaming({
        ...opts,
        portable: data as unknown as PortableRadarrNaming,
      });
    case 'sonarr_naming':
      return _deserializeDependencies.deserializeSonarrNaming({
        ...opts,
        portable: data as unknown as PortableSonarrNaming,
      });
    case 'lidarr_naming':
      return createLidarrNaming({ ...opts, input: data as unknown as PortableLidarrNaming });
    case 'radarr_media_settings':
      return _deserializeDependencies.deserializeRadarrMediaSettings({
        ...opts,
        portable: data as unknown as PortableMediaSettings,
      });
    case 'sonarr_media_settings':
      return _deserializeDependencies.deserializeSonarrMediaSettings({
        ...opts,
        portable: data as unknown as PortableMediaSettings,
      });
    case 'lidarr_media_settings':
      return _deserializeDependencies.deserializeLidarrMediaSettings({
        ...opts,
        portable: data as unknown as PortableLidarrMediaSettings,
      });
    case 'radarr_quality_definitions':
      return _deserializeDependencies.deserializeRadarrQualityDefinitions({
        ...opts,
        portable: data as unknown as PortableQualityDefinitions,
      });
    case 'sonarr_quality_definitions':
      return _deserializeDependencies.deserializeSonarrQualityDefinitions({
        ...opts,
        portable: data as unknown as PortableQualityDefinitions,
      });
    case 'lidarr_quality_definitions':
      return _deserializeDependencies.deserializeLidarrQualityDefinitions({
        ...opts,
        portable: data as unknown as PortableLidarrQualityDefinitions,
      });
    case 'lidarr_metadata_profile':
      return _deserializeDependencies.deserializeLidarrMetadataProfile({
        ...opts,
        portable: data as unknown as PortableLidarrMetadataProfile,
      });
  }

  const exhaustiveCheck: never = entityType;
  throw new Error(`Unsupported entity type: ${exhaustiveCheck}`);
}
