import type { PCDCache } from '#pcd/index.ts';

export const LIDARR_METADATA_PROFILE_SCHEMA_ERROR = 'This database does not expose Lidarr metadata profile tables';

export const LIDARR_TABLE_QUERY_ERRORS = [
  'no such table: lidarr_metadata_profiles',
  'no such table: lidarr_metadata_profile_primary_types',
  'no such table: lidarr_metadata_profile_secondary_types',
  'no such table: lidarr_metadata_profile_release_statuses',
];

export function isLidarrMetadataProfileSchemaError(message: string): boolean {
  return LIDARR_TABLE_QUERY_ERRORS.some((fragment) => message.includes(fragment));
}

export async function validateLidarrMetadataProfileSupport(cache: PCDCache): Promise<boolean> {
  try {
    await cache.kb.selectFrom('lidarr_metadata_profiles').select('id').limit(1).executeTakeFirst();

    await cache.kb
      .selectFrom('lidarr_metadata_profile_primary_types')
      .select('metadata_profile_name')
      .limit(1)
      .executeTakeFirst();

    await cache.kb
      .selectFrom('lidarr_metadata_profile_secondary_types')
      .select('metadata_profile_name')
      .limit(1)
      .executeTakeFirst();

    await cache.kb
      .selectFrom('lidarr_metadata_profile_release_statuses')
      .select('metadata_profile_name')
      .limit(1)
      .executeTakeFirst();

    return true;
  } catch (error) {
    if (error instanceof Error && isLidarrMetadataProfileSchemaError(error.message)) {
      return false;
    }

    throw error;
  }
}

export function getWriteErrorStatus(message: string): number {
  if (isLidarrMetadataProfileSchemaError(message)) {
    return 400;
  }

  if (message.includes('Database instance not found') || message.includes('not found')) {
    return 404;
  }

  if (
    message.includes('already exists') ||
    message.includes('reserved') ||
    message.includes('required') ||
    message.includes('No allowed') ||
    message.includes('Validation failed')
  ) {
    return 400;
  }

  if (message.includes('Base layer requires') || message.includes('Cannot write to base layer')) {
    return 403;
  }

  return 500;
}

export function getReadErrorStatus(message: string): number {
  if (message.includes('not found')) {
    return 404;
  }

  if (isLidarrMetadataProfileSchemaError(message)) {
    return 400;
  }

  return 500;
}
