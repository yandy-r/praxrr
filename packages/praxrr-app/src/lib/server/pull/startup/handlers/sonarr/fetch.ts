import { logger } from '#logger/logger.ts';
import type { BaseArrClient } from '#arr/base.ts';
import {
  classifyStartupFetchError,
  getDelayProfileName,
  getStartupSectionSupportReason,
  isStartupSectionSupported,
} from '../shared.ts';
import type { StartupPullEntityDescriptor, StartupPullSection } from '../../types.ts';
import {
  buildRemoteMediaSettingsSnapshot,
  buildRemoteNamingSnapshot,
  buildRemoteQualityDefinitionsSnapshot,
} from '../../mediaManagement.ts';
import { buildDelayProfileFingerprintFromArr, selectDefaultDelayProfileForStartup } from '../../profileMatching.ts';
import type { SonarrStartupFetchResult, SonarrStartupRemoteSnapshot, SonarrUnsupportedSection } from './types.ts';

const SONARR_SECTIONS: readonly StartupPullSection[] = [
  'qualityProfiles',
  'delayProfiles',
  'metadataProfiles',
  'naming',
  'mediaSettings',
  'qualityDefinitions',
] as const;

function toSectionSnapshot<T>(
  values: readonly T[],
  selector: (value: T) => StartupPullEntityDescriptor
): Omit<StartupPullEntityDescriptor, 'databaseId'>[] {
  return values
    .map((value) => selector(value))
    .sort((left, right) => {
      const byName = left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
      if (byName !== 0) {
        return byName;
      }
      return String(left.id).localeCompare(String(right.id));
    });
}

function promiseIfSupported<T>(section: StartupPullSection, producer: () => Promise<T>): Promise<T> {
  if (!isStartupSectionSupported('sonarr', section)) {
    throw new Error(`Unsupported section requested for Sonarr: ${section}`);
  }

  return producer();
}

export async function collectRemoteSectionSnapshots(client: BaseArrClient): Promise<SonarrStartupFetchResult> {
  const unsupported: SonarrUnsupportedSection[] = [];
  const supported: StartupPullSection[] = [];

  for (const section of SONARR_SECTIONS) {
    const reason = getStartupSectionSupportReason('sonarr', section);
    if (reason === null) {
      supported.push(section);
      continue;
    }

    unsupported.push({ section, reason });
  }

  try {
    const [qualityProfiles, delayProfiles, naming, mediaManagement, qualityDefinitions] = await Promise.all([
      getStartupSectionSupportReason('sonarr', 'qualityProfiles') === null
        ? promiseIfSupported('qualityProfiles', () => client.getQualityProfiles())
        : Promise.resolve([] as const),
      getStartupSectionSupportReason('sonarr', 'delayProfiles') === null
        ? promiseIfSupported('delayProfiles', () => client.getDelayProfiles())
        : Promise.resolve([] as const),
      getStartupSectionSupportReason('sonarr', 'naming') === null
        ? promiseIfSupported('naming', () => client.getNamingConfig())
        : Promise.resolve(null as unknown as ReturnType<typeof client.getNamingConfig>),
      getStartupSectionSupportReason('sonarr', 'mediaSettings') === null
        ? promiseIfSupported('mediaSettings', () => client.getMediaManagementConfig())
        : Promise.resolve(null as unknown as ReturnType<typeof client.getMediaManagementConfig>),
      getStartupSectionSupportReason('sonarr', 'qualityDefinitions') === null
        ? promiseIfSupported('qualityDefinitions', () => client.getQualityDefinitions())
        : Promise.resolve([] as const),
    ]);

    const defaultDelayProfile = selectDefaultDelayProfileForStartup('sonarr', delayProfiles);

    const resources: SonarrStartupRemoteSnapshot['resources'] = {
      qualityProfiles: toSectionSnapshot(qualityProfiles, (remoteProfile) => ({
        id: remoteProfile.id,
        name: remoteProfile.name,
        section: 'qualityProfiles',
        arrType: 'sonarr',
        databaseId: -1,
      })),
      delayProfiles: defaultDelayProfile
        ? toSectionSnapshot([defaultDelayProfile], (remoteProfile) => ({
            id: remoteProfile.id,
            name: getDelayProfileName(remoteProfile),
            section: 'delayProfiles',
            arrType: 'sonarr',
            databaseId: -1,
            fingerprint: buildDelayProfileFingerprintFromArr(remoteProfile),
          }))
        : [],
      naming: naming ? [buildRemoteNamingSnapshot('sonarr', naming)] : [],
      mediaSettings: mediaManagement ? [buildRemoteMediaSettingsSnapshot(mediaManagement, 'sonarr')] : [],
      qualityDefinitions: qualityDefinitions
        ? [buildRemoteQualityDefinitionsSnapshot(qualityDefinitions, 'sonarr')]
        : [],
      metadataProfiles: [],
    };

    return {
      success: true,
      snapshot: {
        supportedSections: supported,
        unsupportedSections: unsupported,
        resources,
      },
    };
  } catch (error) {
    await logger.errorWithTrace(
      'Failed to collect Sonarr startup snapshots',
      error instanceof Error ? error : undefined,
      {
        source: 'StartupPull',
        meta: {
          arrType: 'sonarr',
          error: error instanceof Error ? error.message : String(error),
          stack: error instanceof Error ? error.stack : undefined,
        },
      }
    );
    return classifyStartupFetchError('Sonarr', error);
  }
}
