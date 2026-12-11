import { logger } from '#logger/logger.ts';
import type { BaseArrClient } from '#arr/base.ts';
import type {
  ArrDelayProfile,
  RadarrQualityProfile,
  ArrMediaManagementConfig,
  ArrNamingConfig,
  ArrQualityDefinition,
  LidarrMetadataProfileListResponse,
} from '#arr/types.ts';
import {
  classifyStartupFetchError,
  getDelayProfileName,
  getStartupSectionSupportReason,
  isStartupSectionSupported,
} from '../shared.ts';
import {
  buildRemoteNamingSnapshot,
  buildRemoteMediaSettingsSnapshot,
  buildRemoteQualityDefinitionsSnapshot,
} from '../../mediaManagement.ts';
import { buildRemoteMetadataProfileSnapshot } from '../lidarrMetadata.ts';
import type { StartupPullEntityDescriptor, StartupPullSection } from '../../types.ts';
import { buildDelayProfileFingerprintFromArr, selectDefaultDelayProfileForStartup } from '../../profileMatching.ts';
import type { LidarrStartupFetchResult, LidarrUnsupportedSection } from './types.ts';
import { describeErrorCauses, retryTransientStartupFetch, type StartupFetchRetryOptions } from '../fetchRetry.ts';

const LIDARR_SECTIONS: readonly StartupPullSection[] = [
  'qualityProfiles',
  'delayProfiles',
  'naming',
  'mediaSettings',
  'qualityDefinitions',
  'metadataProfiles',
] as const;

interface LidarrStartupClient extends BaseArrClient {
  getQualityProfiles(): Promise<RadarrQualityProfile[]>;
  getDelayProfiles(): Promise<ArrDelayProfile[]>;
  getNamingConfig(): Promise<ArrNamingConfig>;
  getMediaManagementConfig(): Promise<ArrMediaManagementConfig>;
  getQualityDefinitions(): Promise<ArrQualityDefinition[]>;
  getMetadataProfiles(): Promise<LidarrMetadataProfileListResponse>;
}

function isLidarrStartupClient(client: BaseArrClient): client is LidarrStartupClient {
  return 'getMetadataProfiles' in client && typeof client.getMetadataProfiles === 'function';
}

function sortDescriptorSnapshots(
  items: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[]
): Omit<StartupPullEntityDescriptor, 'databaseId'>[] {
  return [...items].sort((left, right) => {
    const byName = left.name.localeCompare(right.name, undefined, { sensitivity: 'base' });
    if (byName !== 0) {
      return byName;
    }

    return String(left.id).localeCompare(String(right.id));
  });
}

function getTargetHost(client: BaseArrClient): string | undefined {
  const host = (client as { targetHost?: unknown }).targetHost;
  return typeof host === 'string' && host.length > 0 ? host : undefined;
}

export async function collectRemoteSectionSnapshots(
  client: BaseArrClient,
  retryOptions: StartupFetchRetryOptions = {}
): Promise<LidarrStartupFetchResult> {
  if (!isLidarrStartupClient(client)) {
    throw new Error('Cannot collect Lidarr startup snapshots: client is not a Lidarr client');
  }

  // Guarded by `isLidarrStartupClient`, this narrow cast keeps behavior type-safe instead
  // of using a double `as unknown as LidarrStartupClient` cast.
  const lidarrClient = client;
  const unsupportedSections: LidarrUnsupportedSection[] = [];
  const supportedSections: StartupPullSection[] = [];

  for (const section of LIDARR_SECTIONS) {
    const reason = getStartupSectionSupportReason('lidarr', section);
    if (reason === null) {
      supportedSections.push(section);
      continue;
    }

    unsupportedSections.push({ section, reason });
  }

  const targetHost = getTargetHost(lidarrClient);

  try {
    const [qualityProfiles, delayProfiles, naming, mediaSettings, qualityDefinitions, metadataProfiles] =
      await retryTransientStartupFetch(
        () =>
          Promise.all([
            isStartupSectionSupported('lidarr', 'qualityProfiles')
              ? lidarrClient.getQualityProfiles()
              : Promise.resolve([] as const),
            isStartupSectionSupported('lidarr', 'delayProfiles')
              ? lidarrClient.getDelayProfiles()
              : Promise.resolve([] as const),
            isStartupSectionSupported('lidarr', 'naming')
              ? lidarrClient.getNamingConfig()
              : Promise.resolve(null as ArrNamingConfig | null),
            isStartupSectionSupported('lidarr', 'mediaSettings')
              ? lidarrClient.getMediaManagementConfig()
              : Promise.resolve(null as ArrMediaManagementConfig | null),
            isStartupSectionSupported('lidarr', 'qualityDefinitions')
              ? lidarrClient.getQualityDefinitions()
              : Promise.resolve([] as const),
            isStartupSectionSupported('lidarr', 'metadataProfiles')
              ? lidarrClient.getMetadataProfiles()
              : Promise.resolve([] as const),
          ]),
        {
          ...retryOptions,
          onRetry: async (attempt, delayMs, error) => {
            await logger.warn('Lidarr startup snapshot request did not reach the instance; retrying', {
              source: 'StartupPull',
              meta: {
                arrType: 'lidarr',
                targetHost,
                attempt,
                delayMs,
                error: error instanceof Error ? error.message : String(error),
                causes: describeErrorCauses(error),
              },
            });
            await retryOptions.onRetry?.(attempt, delayMs, error);
          },
        }
      );

    const remoteQualityProfiles = sortDescriptorSnapshots(
      qualityProfiles.map((profile) => ({
        id: profile.id,
        name: profile.name,
        section: 'qualityProfiles',
        arrType: 'lidarr',
        databaseId: -1,
        fingerprint: null,
      }))
    );

    const remoteDelayProfiles = sortDescriptorSnapshots(
      (() => {
        const defaultDelayProfile = selectDefaultDelayProfileForStartup('lidarr', delayProfiles);
        if (!defaultDelayProfile) {
          return [];
        }

        return [
          {
            id: defaultDelayProfile.id,
            name: getDelayProfileName(defaultDelayProfile),
            section: 'delayProfiles' as const,
            arrType: 'lidarr' as const,
            databaseId: -1,
            fingerprint: buildDelayProfileFingerprintFromArr(defaultDelayProfile),
          },
        ];
      })()
    );

    const remoteMetadataProfiles = sortDescriptorSnapshots(
      metadataProfiles.map((profile) => buildRemoteMetadataProfileSnapshot(profile))
    );

    const resources = {
      qualityProfiles: remoteQualityProfiles,
      delayProfiles: remoteDelayProfiles,
      naming: naming ? sortDescriptorSnapshots([buildRemoteNamingSnapshot('lidarr', naming)]) : [],
      mediaSettings: mediaSettings
        ? sortDescriptorSnapshots([buildRemoteMediaSettingsSnapshot(mediaSettings, 'lidarr')])
        : [],
      qualityDefinitions: qualityDefinitions
        ? sortDescriptorSnapshots([buildRemoteQualityDefinitionsSnapshot(qualityDefinitions, 'lidarr')])
        : [],
      metadataProfiles: remoteMetadataProfiles,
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
      'Failed to collect Lidarr startup snapshots',
      error instanceof Error ? error : undefined,
      {
        source: 'StartupPull',
        meta: {
          arrType: 'lidarr',
          targetHost,
          error: error instanceof Error ? error.message : String(error),
          causes: describeErrorCauses(error),
          stack: error instanceof Error ? error.stack : undefined,
        },
      }
    );
    return classifyStartupFetchError('Lidarr', error);
  }
}
