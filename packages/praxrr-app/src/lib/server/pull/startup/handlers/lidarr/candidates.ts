import { logger } from '#logger/logger.ts';
import { pcdManager } from '#pcd/index.ts';
import { sortStartupCandidates } from '../shared.ts';
import { collectStartupMediaManagementCandidates } from '../../mediaManagement.ts';
import * as qualityProfileQueries from '#pcd/entities/qualityProfiles/index.ts';
import * as delayProfileQueries from '#pcd/entities/delayProfiles/read.ts';
import { collectStartupMetadataProfileCandidates } from '../lidarrMetadata.ts';
import type { StartupPullEntityDescriptor } from '../../types.ts';
import { buildDelayProfileFingerprintFromLocal } from '../../profileMatching.ts';
import type { LidarrStartupCandidates } from './types.ts';

export async function collectLidarrStartupCandidates(databaseIds: readonly number[]): Promise<LidarrStartupCandidates> {
  const qualityProfiles: StartupPullEntityDescriptor[] = [];
  const delayProfiles: StartupPullEntityDescriptor[] = [];
  const naming: StartupPullEntityDescriptor[] = [];
  const mediaSettings: StartupPullEntityDescriptor[] = [];
  const qualityDefinitions: StartupPullEntityDescriptor[] = [];
  const metadataProfiles: StartupPullEntityDescriptor[] = [];

  for (const databaseId of databaseIds) {
    const cache = pcdManager.getCache(databaseId);
    if (!cache) {
      await logger.warn(`PCD cache not found for database ${databaseId}, skipping`, {
        source: 'StartupPull',
        meta: {
          arrType: 'lidarr',
          databaseId,
        },
      });
      continue;
    }

    const [qualityProfileRows, delayProfileRows, mediaManagementCandidates, metadataProfileCandidates] =
      await Promise.all([
        qualityProfileQueries.list(cache, 'lidarr'),
        delayProfileQueries.list(cache),
        collectStartupMediaManagementCandidates(cache, databaseId, 'lidarr'),
        collectStartupMetadataProfileCandidates(cache, databaseId),
      ]);

    for (const row of qualityProfileRows) {
      qualityProfiles.push({
        id: row.id,
        name: row.name,
        section: 'qualityProfiles',
        arrType: 'lidarr',
        databaseId,
      });
    }

    for (const row of delayProfileRows) {
      delayProfiles.push({
        id: row.id,
        name: row.name,
        section: 'delayProfiles',
        arrType: 'lidarr',
        databaseId,
        fingerprint: buildDelayProfileFingerprintFromLocal(row),
      });
    }

    naming.push(...mediaManagementCandidates.naming);
    mediaSettings.push(...mediaManagementCandidates.mediaSettings);
    qualityDefinitions.push(...mediaManagementCandidates.qualityDefinitions);
    metadataProfiles.push(...metadataProfileCandidates);
  }

  return {
    qualityProfiles: sortStartupCandidates(qualityProfiles),
    delayProfiles: sortStartupCandidates(delayProfiles),
    naming: sortStartupCandidates(naming),
    mediaSettings: sortStartupCandidates(mediaSettings),
    qualityDefinitions: sortStartupCandidates(qualityDefinitions),
    metadataProfiles: sortStartupCandidates(metadataProfiles),
  };
}
