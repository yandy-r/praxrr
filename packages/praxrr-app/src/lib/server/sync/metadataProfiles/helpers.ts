/**
 * Metadata profile syncer helpers
 *
 * PCD cache reads, remote profile matching, and error detail extraction.
 */

import { getCache } from '#pcd/index.ts';
import type { LidarrMetadataProfile as PcdMetadataProfile } from '#pcd/entities/metadataProfiles/read.ts';
import type { LidarrMetadataProfile } from '#arr/types.ts';
import { HttpError } from '#http/types.ts';

export function readErrorDetails(error: unknown): { message: string; response?: unknown } {
  if (error instanceof Error) {
    if (error instanceof HttpError) {
      return {
        message: error.message,
        response: error.response,
      };
    }
    return { message: error.message };
  }

  return { message: 'Unknown error' };
}

export function findMatchingRemoteProfile(
  profileName: string,
  remoteProfiles: ReadonlyArray<LidarrMetadataProfile>
): LidarrMetadataProfile | undefined {
  return remoteProfiles.find((profile) => profile.name === profileName);
}

export async function getMetadataProfileFromCache(
  databaseId: number,
  name: string
): Promise<PcdMetadataProfile | null> {
  const cache = getCache(databaseId);
  if (!cache) return null;

  const profile = await cache.kb
    .selectFrom('lidarr_metadata_profiles')
    .select(['id', 'name', 'description'])
    .where('name', '=', name)
    .executeTakeFirst();

  if (!profile) return null;

  const [primaryRows, secondaryRows, statusRows] = await Promise.all([
    cache.kb
      .selectFrom('lidarr_metadata_profile_primary_types')
      .select(['type_id', 'name', 'allowed'])
      .where('metadata_profile_name', '=', profile.name)
      .orderBy('type_id')
      .execute(),
    cache.kb
      .selectFrom('lidarr_metadata_profile_secondary_types')
      .select(['type_id', 'name', 'allowed'])
      .where('metadata_profile_name', '=', profile.name)
      .orderBy('type_id')
      .execute(),
    cache.kb
      .selectFrom('lidarr_metadata_profile_release_statuses')
      .select(['status_id', 'name', 'allowed'])
      .where('metadata_profile_name', '=', profile.name)
      .orderBy('status_id')
      .execute(),
  ]);

  return {
    id: profile.id,
    name: profile.name,
    description: profile.description,
    primaryAlbumTypes: primaryRows.map((row) => ({
      typeId: row.type_id,
      name: row.name,
      allowed: row.allowed === 1,
    })),
    secondaryAlbumTypes: secondaryRows.map((row) => ({
      typeId: row.type_id,
      name: row.name,
      allowed: row.allowed === 1,
    })),
    releaseStatuses: statusRows.map((row) => ({
      statusId: row.status_id,
      name: row.name,
      allowed: row.allowed === 1,
    })),
  };
}
