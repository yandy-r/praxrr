/**
 * Entity Deserialization
 *
 * Creates entities from portable format by calling existing PCD create functions.
 * Used by clone (serialize → rename → deserialize) and import.
 */

import type {
  PortableDelayProfile,
  PortableRegularExpression,
  PortableCustomFormat,
  PortableQualityProfile,
  PortableLidarrNaming,
  PortableLidarrMediaSettings,
  PortableLidarrMetadataProfile,
  PortableRadarrNaming,
  PortableSonarrNaming,
  PortableMediaSettings,
  PortableQualityDefinitions,
  PortableLidarrQualityDefinitions,
} from '#shared/pcd/portable.ts';
import type { EntityType } from '#shared/pcd/portable.ts';
import type { DeserializeByEntityTypeOptions, EntityDeserializer } from './deserializeTypes.ts';
import { deserializeCustomFormat, deserializeQualityProfile } from './deserializeProfiles.ts';
import {
  deserializeDelayProfile,
  deserializeRegularExpression,
  deserializeRadarrNaming,
  deserializeSonarrNaming,
  deserializeLidarrNaming,
  deserializeRadarrMediaSettings,
  deserializeSonarrMediaSettings,
  deserializeLidarrMediaSettings,
  deserializeRadarrQualityDefinitions,
  deserializeSonarrQualityDefinitions,
  deserializeLidarrQualityDefinitions,
  deserializeLidarrMetadataProfile,
} from './deserializeSimple.ts';

export type {
  SkippedEntityNames,
  DropLogLevel,
  EntityDeserializerOptions,
  EntityDeserializer,
  DeserializeByEntityTypeOptions,
} from './deserializeTypes.ts';
export { deserializeCustomFormat, deserializeQualityProfile } from './deserializeProfiles.ts';
export {
  deserializeDelayProfile,
  deserializeRegularExpression,
  deserializeRadarrNaming,
  deserializeSonarrNaming,
  deserializeLidarrNaming,
  deserializeRadarrMediaSettings,
  deserializeSonarrMediaSettings,
  deserializeLidarrMediaSettings,
  deserializeRadarrQualityDefinitions,
  deserializeSonarrQualityDefinitions,
  deserializeLidarrQualityDefinitions,
  deserializeLidarrMetadataProfile,
} from './deserializeSimple.ts';

const ENTITY_DESERIALIZERS: Record<EntityType, EntityDeserializer> = {
  delay_profile: (options) => {
    return deserializeDelayProfile({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableDelayProfile>(options.data),
    });
  },
  regular_expression: (options) => {
    return deserializeRegularExpression({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableRegularExpression>(options.data),
    });
  },
  custom_format: (options) => {
    return deserializeCustomFormat({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableCustomFormat>(options.data),
      skippedNames: options.skippedNames,
      dropLogLevel: options.dropLogLevel,
    });
  },
  quality_profile: (options) => {
    return deserializeQualityProfile({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableQualityProfile>(options.data),
      skippedNames: options.skippedNames,
      dropLogLevel: options.dropLogLevel,
    });
  },
  radarr_naming: (options) => {
    return deserializeRadarrNaming({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableRadarrNaming>(options.data),
    });
  },
  sonarr_naming: (options) => {
    return deserializeSonarrNaming({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableSonarrNaming>(options.data),
    });
  },
  lidarr_naming: (options) => {
    return deserializeLidarrNaming({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableLidarrNaming>(options.data),
    });
  },
  radarr_media_settings: (options) => {
    return deserializeRadarrMediaSettings({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableMediaSettings>(options.data),
    });
  },
  sonarr_media_settings: (options) => {
    return deserializeSonarrMediaSettings({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableMediaSettings>(options.data),
    });
  },
  lidarr_media_settings: (options) => {
    return deserializeLidarrMediaSettings({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableLidarrMediaSettings>(options.data),
    });
  },
  radarr_quality_definitions: (options) => {
    return deserializeRadarrQualityDefinitions({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableQualityDefinitions>(options.data),
    });
  },
  sonarr_quality_definitions: (options) => {
    return deserializeSonarrQualityDefinitions({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableQualityDefinitions>(options.data),
    });
  },
  lidarr_quality_definitions: (options) => {
    return deserializeLidarrQualityDefinitions({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableLidarrQualityDefinitions>(options.data),
    });
  },
  lidarr_metadata_profile: (options) => {
    return deserializeLidarrMetadataProfile({
      databaseId: options.databaseId,
      cache: options.cache,
      layer: options.layer,
      portable: asPortableData<PortableLidarrMetadataProfile>(options.data),
    });
  },
};

/**
 * Cast helper for already-validated portable entity payloads.
 *
 * @precondition Call `validatePortableData` for the target entity type before invoking this helper.
 */
function asPortableData<T>(data: unknown): T {
  return data as unknown as T;
}

export function getEntityDeserializer(entityType: EntityType): EntityDeserializer {
  return ENTITY_DESERIALIZERS[entityType];
}

export async function deserializeByEntityType({
  databaseId,
  cache,
  layer,
  entityType,
  data,
}: DeserializeByEntityTypeOptions) {
  const handler = getEntityDeserializer(entityType);
  return handler({
    databaseId,
    cache,
    layer,
    data,
  });
}
