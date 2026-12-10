import { logger } from '#logger/logger.ts';
import * as qualityProfileQueries from '#pcd/entities/qualityProfiles/index.ts';
import * as delayProfileQueries from '#pcd/entities/delayProfiles/read.ts';
import { pcdManager } from '#pcd/index.ts';
import { sortStartupCandidates } from '../shared.ts';
import type { StartupPullEntityDescriptor } from '../../types.ts';
import { collectStartupMediaManagementCandidates } from '../../mediaManagement.ts';
import { buildDelayProfileFingerprintFromLocal } from '../../profileMatching.ts';
import type { RadarrStartupCandidates } from './types.ts';

export async function collectRadarrStartupCandidates(databaseIds: readonly number[]): Promise<RadarrStartupCandidates> {
  const qualityProfiles: StartupPullEntityDescriptor[] = [];
  const delayProfiles: StartupPullEntityDescriptor[] = [];
  const naming: StartupPullEntityDescriptor[] = [];
  const mediaSettings: StartupPullEntityDescriptor[] = [];
  const qualityDefinitions: StartupPullEntityDescriptor[] = [];

  for (const databaseId of databaseIds) {
    const cache = pcdManager.getCache(databaseId);
    if (!cache) {
      await logger.warn(`PCD cache not found for database ${databaseId}, skipping`, {
        source: 'StartupPull',
        meta: {
          arrType: 'radarr',
          databaseId,
        },
      });
      continue;
    }

    const [qualityRows, delayRows, mediaManagementCandidates] = await Promise.all([
      qualityProfileQueries.list(cache, 'radarr'),
      delayProfileQueries.list(cache),
      collectStartupMediaManagementCandidates(cache, databaseId, 'radarr'),
    ]);

    for (const profile of qualityRows) {
      qualityProfiles.push({
        id: profile.id,
        name: profile.name,
        section: 'qualityProfiles',
        arrType: 'radarr',
        databaseId,
      });
    }

    for (const profile of delayRows) {
      delayProfiles.push({
        id: profile.id,
        name: profile.name,
        section: 'delayProfiles',
        arrType: 'radarr',
        databaseId,
        fingerprint: buildDelayProfileFingerprintFromLocal(profile),
      });
    }

    naming.push(...mediaManagementCandidates.naming);
    mediaSettings.push(...mediaManagementCandidates.mediaSettings);
    qualityDefinitions.push(...mediaManagementCandidates.qualityDefinitions);
  }

  return {
    qualityProfiles: sortStartupCandidates(qualityProfiles),
    delayProfiles: sortStartupCandidates(delayProfiles),
    naming: sortStartupCandidates(naming),
    mediaSettings: sortStartupCandidates(mediaSettings),
    qualityDefinitions: sortStartupCandidates(qualityDefinitions),
    metadataProfiles: [],
  };
}
