/**
 * Entity Deserialization: single-call entities (delay profiles, regular expressions, naming,
 * media settings, quality definitions, metadata profiles).
 */

import type {
  PortableDelayProfile,
  PortableRegularExpression,
  PortableLidarrNaming,
  PortableLidarrMediaSettings,
  PortableLidarrMetadataProfile,
  PortableRadarrNaming,
  PortableSonarrNaming,
  PortableMediaSettings,
  PortableQualityDefinitions,
  PortableLidarrQualityDefinitions,
} from '#shared/pcd/portable.ts';
import * as delayProfileQueries from './delayProfiles/index.ts';
import * as regexQueries from './regularExpressions/index.ts';
import * as namingQueries from './mediaManagement/naming/index.ts';
import * as mediaSettingsQueries from './mediaManagement/media-settings/index.ts';
import * as qualityDefsQueries from './mediaManagement/quality-definitions/index.ts';
import * as metadataProfilesQueries from './metadataProfiles/index.ts';
import { createLidarrNaming } from './mediaManagement/naming/create.ts';
import {
  normalizeLidarrMetadataProfileReleaseStatusRows,
  normalizeLidarrMetadataProfileTypeRows,
} from './metadataProfiles/normalize.ts';
import type { DeserializeOptions } from './deserializeTypes.ts';

export async function deserializeDelayProfile(options: DeserializeOptions<PortableDelayProfile>) {
  const { databaseId, cache, layer, portable } = options;

  return delayProfileQueries.create({
    databaseId,
    cache,
    layer,
    input: portable,
  });
}

export async function deserializeRegularExpression(options: DeserializeOptions<PortableRegularExpression>) {
  const { databaseId, cache, layer, portable } = options;

  return regexQueries.create({
    databaseId,
    cache,
    layer,
    input: portable,
  });
}
export async function deserializeRadarrNaming(options: DeserializeOptions<PortableRadarrNaming>) {
  const { databaseId, cache, layer, portable } = options;

  return namingQueries.createRadarrNaming({
    databaseId,
    cache,
    layer,
    input: portable,
  });
}

export async function deserializeSonarrNaming(options: DeserializeOptions<PortableSonarrNaming>) {
  const { databaseId, cache, layer, portable } = options;

  return namingQueries.createSonarrNaming({
    databaseId,
    cache,
    layer,
    input: portable,
  });
}

export async function deserializeLidarrNaming(options: DeserializeOptions<PortableLidarrNaming>) {
  const { databaseId, cache, layer, portable } = options;

  return createLidarrNaming({
    databaseId,
    cache,
    layer,
    input: portable,
  });
}

export async function deserializeRadarrMediaSettings(options: DeserializeOptions<PortableMediaSettings>) {
  const { databaseId, cache, layer, portable } = options;

  return mediaSettingsQueries.createRadarrMediaSettings({
    databaseId,
    cache,
    layer,
    input: portable,
  });
}

export async function deserializeSonarrMediaSettings(options: DeserializeOptions<PortableMediaSettings>) {
  const { databaseId, cache, layer, portable } = options;

  return mediaSettingsQueries.createSonarrMediaSettings({
    databaseId,
    cache,
    layer,
    input: portable,
  });
}

export async function deserializeLidarrMediaSettings(options: DeserializeOptions<PortableLidarrMediaSettings>) {
  const { databaseId, cache, layer, portable } = options;

  return mediaSettingsQueries.createLidarrMediaSettings({
    databaseId,
    cache,
    layer,
    input: portable,
  });
}

export async function deserializeRadarrQualityDefinitions(options: DeserializeOptions<PortableQualityDefinitions>) {
  const { databaseId, cache, layer, portable } = options;

  return qualityDefsQueries.createRadarrQualityDefinitions({
    databaseId,
    cache,
    layer,
    input: portable,
  });
}

export async function deserializeSonarrQualityDefinitions(options: DeserializeOptions<PortableQualityDefinitions>) {
  const { databaseId, cache, layer, portable } = options;

  return qualityDefsQueries.createSonarrQualityDefinitions({
    databaseId,
    cache,
    layer,
    input: portable,
  });
}

export async function deserializeLidarrQualityDefinitions(
  options: DeserializeOptions<PortableLidarrQualityDefinitions>
) {
  const { databaseId, cache, layer, portable } = options;

  return qualityDefsQueries.createLidarrQualityDefinitions({
    databaseId,
    cache,
    layer,
    input: portable,
  });
}

export async function deserializeLidarrMetadataProfile(options: DeserializeOptions<PortableLidarrMetadataProfile>) {
  const { databaseId, cache, layer, portable } = options;

  return metadataProfilesQueries.create({
    databaseId,
    cache,
    layer,
    input: {
      name: portable.name,
      description: portable.description,
      primaryAlbumTypes: normalizeLidarrMetadataProfileTypeRows('primary', portable.primaryTypes),
      secondaryAlbumTypes: normalizeLidarrMetadataProfileTypeRows('secondary', portable.secondaryTypes),
      releaseStatuses: normalizeLidarrMetadataProfileReleaseStatusRows(portable.releaseStatuses),
    },
  });
}
