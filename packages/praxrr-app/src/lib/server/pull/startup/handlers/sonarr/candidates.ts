import { logger } from '#logger/logger.ts';
import * as qualityProfileQueries from '#pcd/entities/qualityProfiles/index.ts';
import * as delayProfileQueries from '#pcd/entities/delayProfiles/index.ts';
import { pcdManager } from '#pcd/index.ts';
import { sortStartupCandidates } from '../shared.ts';
import type { StartupPullEntityDescriptor } from '../../types.ts';
import { collectStartupMediaManagementCandidates } from '../../mediaManagement.ts';
import { buildDelayProfileFingerprintFromLocal } from '../../profileMatching.ts';
import type { SonarrStartupCandidates } from './types.ts';

export async function collectSonarrStartupCandidates(databaseIds: readonly number[]): Promise<SonarrStartupCandidates> {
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
          arrType: 'sonarr',
          databaseId,
        },
      });
      continue;
    }

    const [qualityRows, delayRows, mediaManagementCandidates] = await Promise.all([
      qualityProfileQueries.list(cache, 'sonarr'),
      delayProfileQueries.list(cache),
      collectStartupMediaManagementCandidates(cache, databaseId, 'sonarr'),
    ]);

    qualityProfiles.push(
      ...qualityRows.map(
        (
          profile
        ): {
          id: number;
          name: string;
          section: 'qualityProfiles';
          arrType: 'sonarr';
          databaseId: number;
        } => ({
          id: profile.id,
          name: profile.name,
          section: 'qualityProfiles',
          arrType: 'sonarr',
          databaseId,
        })
      )
    );

    delayProfiles.push(
      ...delayRows.map(
        (
          profile
        ): {
          id: number;
          name: string;
          section: 'delayProfiles';
          arrType: 'sonarr';
          databaseId: number;
          fingerprint: string | null;
        } => ({
          id: profile.id,
          name: profile.name,
          section: 'delayProfiles',
          arrType: 'sonarr',
          databaseId,
          fingerprint: buildDelayProfileFingerprintFromLocal(profile),
        })
      )
    );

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
