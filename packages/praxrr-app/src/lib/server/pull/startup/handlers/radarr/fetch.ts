import { logger } from '#logger/logger.ts';
import type { BaseArrClient } from '#arr/base.ts';
import { classifyStartupFetchError, getDelayProfileName, getStartupSectionSupportReason } from '../shared.ts';
import type { StartupPullEntityDescriptor, StartupPullSection } from '../../types.ts';
import {
  buildRemoteMediaSettingsSnapshot,
  buildRemoteNamingSnapshot,
  buildRemoteQualityDefinitionsSnapshot,
} from '../../mediaManagement.ts';
import { buildDelayProfileFingerprintFromArr, selectDefaultDelayProfileForStartup } from '../../profileMatching.ts';
import type { RadarrStartupFetchResult, RadarrStartupRemoteSnapshot, RadarrUnsupportedSection } from './types.ts';

const RADARR_SECTIONS: readonly StartupPullSection[] = [
  'qualityProfiles',
  'delayProfiles',
  'metadataProfiles',
  'naming',
  'mediaSettings',
  'qualityDefinitions',
] as const;

function toSectionSnapshot(
  values: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[]
): readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[] {
  return [...values].sort((left, right) => {
    const byName = left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
    if (byName !== 0) {
      return byName;
    }

    return String(left.id).localeCompare(String(right.id));
  });
}

export async function collectRemoteSectionSnapshots(client: BaseArrClient): Promise<RadarrStartupFetchResult> {
  const unsupportedSections: RadarrUnsupportedSection[] = [];
  const supportedSections: StartupPullSection[] = [];
  const supportLookup = new Map<StartupPullSection, string | null>();

  for (const section of RADARR_SECTIONS) {
    const reason = getStartupSectionSupportReason('radarr', section);
    supportLookup.set(section, reason);
    if (reason === null) {
      supportedSections.push(section);
      continue;
    }

    unsupportedSections.push({
      section,
      reason,
    });
  }

  try {
    const [qualityProfiles, delayProfiles, naming, mediaManagement, qualityDefinitions] = await Promise.all([
      supportLookup.get('qualityProfiles') === null
        ? client.getQualityProfiles()
        : Promise.resolve([] as Awaited<ReturnType<typeof client.getQualityProfiles>>),
      supportLookup.get('delayProfiles') === null
        ? client.getDelayProfiles()
        : Promise.resolve([] as Awaited<ReturnType<typeof client.getDelayProfiles>>),
      supportLookup.get('naming') === null
        ? client.getNamingConfig()
        : Promise.resolve(null as unknown as Awaited<ReturnType<typeof client.getNamingConfig>>),
      supportLookup.get('mediaSettings') === null
        ? client.getMediaManagementConfig()
        : Promise.resolve(null as unknown as Awaited<ReturnType<typeof client.getMediaManagementConfig>>),
      supportLookup.get('qualityDefinitions') === null
        ? client.getQualityDefinitions()
        : Promise.resolve([] as Awaited<ReturnType<typeof client.getQualityDefinitions>>),
    ]);

    const defaultDelayProfile = selectDefaultDelayProfileForStartup('radarr', delayProfiles);

    const resources: RadarrStartupRemoteSnapshot['resources'] = {
      qualityProfiles: toSectionSnapshot(
        qualityProfiles.map((profile) => ({
          id: profile.id,
          name: profile.name,
          section: 'qualityProfiles',
          arrType: 'radarr',
        }))
      ),
      delayProfiles: defaultDelayProfile
        ? toSectionSnapshot([
            {
              id: defaultDelayProfile.id,
              // ArrDelayProfile typing omits `name` in places, but some API versions provide it;
              // this helper accepts optional name and falls back to `Delay Profile {id}`.
              name: getDelayProfileName(defaultDelayProfile),
              section: 'delayProfiles',
              arrType: 'radarr',
              fingerprint: buildDelayProfileFingerprintFromArr(defaultDelayProfile),
            },
          ])
        : [],
      naming: naming ? toSectionSnapshot([buildRemoteNamingSnapshot('radarr', naming)]) : [],
      mediaSettings: mediaManagement
        ? toSectionSnapshot([buildRemoteMediaSettingsSnapshot(mediaManagement, 'radarr')])
        : [],
      qualityDefinitions: qualityDefinitions
        ? toSectionSnapshot([buildRemoteQualityDefinitionsSnapshot(qualityDefinitions, 'radarr')])
        : [],
      metadataProfiles: [],
    };

    return {
      success: true,
      snapshot: {
        supportedSections,
        unsupportedSections,
        resources,
      },
    };
  } catch (error) {
    await logger.errorWithTrace(
      'Failed to collect Radarr startup snapshots',
      error instanceof Error ? error : undefined,
      {
        source: 'StartupPull',
        meta: {
          arrType: 'radarr',
          error: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined,
        },
      }
    );
    return classifyStartupFetchError('Radarr', error, {
      programmingErrorLabel: 'programming error',
      unknownErrorMessage: 'Radarr startup adapter fetch failed due to an unknown error.',
    });
  }
}
