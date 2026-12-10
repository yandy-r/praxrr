/**
 * Metadata profile payload builders
 *
 * Transforms PCD metadata profiles into Lidarr payloads, normalized against the Lidarr schema.
 */

import type {
  LidarrMetadataProfile as PcdMetadataProfile,
  MetadataProfileAlbumTypeToggle,
  MetadataProfileReleaseStatusToggle,
} from '#pcd/entities/metadataProfiles/read.ts';
import type {
  LidarrMetadataProfileCreatePayload,
  LidarrMetadataProfileSchema,
  LidarrProfilePrimaryAlbumTypeItem,
  LidarrProfileReleaseStatusItem,
  LidarrProfileSecondaryAlbumTypeItem,
} from '#arr/types.ts';

const METADATA_PROFILE_SCHEMA_FALLBACK: Omit<LidarrMetadataProfileSchema, 'id' | 'name'> = {
  primaryAlbumTypes: [
    { albumType: { id: 0, name: 'Album' }, allowed: false },
    { albumType: { id: 1, name: 'EP' }, allowed: false },
    { albumType: { id: 2, name: 'Single' }, allowed: false },
    { albumType: { id: 3, name: 'Broadcast' }, allowed: false },
    { albumType: { id: 4, name: 'Other' }, allowed: false },
  ],
  secondaryAlbumTypes: [
    { albumType: { id: 0, name: 'Studio' }, allowed: false },
    { albumType: { id: 1, name: 'Compilation' }, allowed: false },
    { albumType: { id: 2, name: 'Soundtrack' }, allowed: false },
    { albumType: { id: 3, name: 'Spokenword' }, allowed: false },
    { albumType: { id: 4, name: 'Interview' }, allowed: false },
    { albumType: { id: 6, name: 'Live' }, allowed: false },
    { albumType: { id: 7, name: 'Remix' }, allowed: false },
    { albumType: { id: 8, name: 'DJ-mix' }, allowed: false },
    { albumType: { id: 9, name: 'Mixtape/Street' }, allowed: false },
    { albumType: { id: 10, name: 'Demo' }, allowed: false },
    { albumType: { id: 11, name: 'Audio drama' }, allowed: false },
  ],
  releaseStatuses: [
    { releaseStatus: { id: 0, name: 'Official' }, allowed: false },
    { releaseStatus: { id: 1, name: 'Promotion' }, allowed: false },
    { releaseStatus: { id: 2, name: 'Bootleg' }, allowed: false },
    { releaseStatus: { id: 3, name: 'Pseudo-Release' }, allowed: false },
  ],
};

function toPrimaryAlbumTypeItem(toggle: MetadataProfileAlbumTypeToggle): LidarrProfilePrimaryAlbumTypeItem {
  return {
    albumType: {
      id: toggle.typeId,
      name: toggle.name,
    },
    allowed: toggle.allowed,
  };
}

function toSecondaryAlbumTypeItem(toggle: MetadataProfileAlbumTypeToggle): LidarrProfileSecondaryAlbumTypeItem {
  return {
    albumType: {
      id: toggle.typeId,
      name: toggle.name,
    },
    allowed: toggle.allowed,
  };
}

function toReleaseStatusItem(toggle: MetadataProfileReleaseStatusToggle): LidarrProfileReleaseStatusItem {
  return {
    releaseStatus: {
      id: toggle.statusId,
      name: toggle.name,
    },
    allowed: toggle.allowed,
  };
}

function normalizePrimaryAlbumTypes(
  profile: PcdMetadataProfile,
  schema: LidarrMetadataProfileSchema
): LidarrProfilePrimaryAlbumTypeItem[] {
  const allowedByTypeId = new Map<number, boolean>(
    profile.primaryAlbumTypes.map((entry) => [entry.typeId, entry.allowed])
  );

  return schema.primaryAlbumTypes.map((item) => ({
    albumType: {
      id: item.albumType.id,
      name: item.albumType.name,
    },
    allowed: allowedByTypeId.get(item.albumType.id) ?? false,
  }));
}

function normalizeSecondaryAlbumTypes(
  profile: PcdMetadataProfile,
  schema: LidarrMetadataProfileSchema
): LidarrProfileSecondaryAlbumTypeItem[] {
  const allowedByTypeId = new Map<number, boolean>(
    profile.secondaryAlbumTypes.map((entry) => [entry.typeId, entry.allowed])
  );

  return schema.secondaryAlbumTypes.map((item) => ({
    albumType: {
      id: item.albumType.id,
      name: item.albumType.name,
    },
    allowed: allowedByTypeId.get(item.albumType.id) ?? false,
  }));
}

function normalizeReleaseStatuses(
  profile: PcdMetadataProfile,
  schema: LidarrMetadataProfileSchema
): LidarrProfileReleaseStatusItem[] {
  const allowedByStatusId = new Map<number, boolean>(
    profile.releaseStatuses.map((entry) => [entry.statusId, entry.allowed])
  );

  return schema.releaseStatuses.map((item) => ({
    releaseStatus: {
      id: item.releaseStatus.id,
      name: item.releaseStatus.name,
    },
    allowed: allowedByStatusId.get(item.releaseStatus.id) ?? false,
  }));
}

function transform(profile: PcdMetadataProfile): LidarrMetadataProfileCreatePayload {
  return {
    name: profile.name,
    primaryAlbumTypes: profile.primaryAlbumTypes.map(toPrimaryAlbumTypeItem),
    secondaryAlbumTypes: profile.secondaryAlbumTypes.map(toSecondaryAlbumTypeItem),
    releaseStatuses: profile.releaseStatuses.map(toReleaseStatusItem),
  };
}

export function buildPayload(
  profile: PcdMetadataProfile,
  schema?: LidarrMetadataProfileSchema | null
): LidarrMetadataProfileCreatePayload {
  if (!schema) {
    return transform(profile);
  }

  return {
    name: profile.name,
    primaryAlbumTypes: normalizePrimaryAlbumTypes(profile, schema),
    secondaryAlbumTypes: normalizeSecondaryAlbumTypes(profile, schema),
    releaseStatuses: normalizeReleaseStatuses(profile, schema),
  };
}

export function normalizeSchema(schema: LidarrMetadataProfileSchema | null | undefined): LidarrMetadataProfileSchema {
  if (!schema) {
    return {
      id: 0,
      name: '',
      ...METADATA_PROFILE_SCHEMA_FALLBACK,
    };
  }

  return {
    id: schema.id ?? 0,
    name: schema.name,
    primaryAlbumTypes:
      Array.isArray(schema.primaryAlbumTypes) && schema.primaryAlbumTypes.length > 0
        ? schema.primaryAlbumTypes
        : METADATA_PROFILE_SCHEMA_FALLBACK.primaryAlbumTypes,
    secondaryAlbumTypes:
      Array.isArray(schema.secondaryAlbumTypes) && schema.secondaryAlbumTypes.length > 0
        ? schema.secondaryAlbumTypes
        : METADATA_PROFILE_SCHEMA_FALLBACK.secondaryAlbumTypes,
    releaseStatuses:
      Array.isArray(schema.releaseStatuses) && schema.releaseStatuses.length > 0
        ? schema.releaseStatuses
        : METADATA_PROFILE_SCHEMA_FALLBACK.releaseStatuses,
  };
}
