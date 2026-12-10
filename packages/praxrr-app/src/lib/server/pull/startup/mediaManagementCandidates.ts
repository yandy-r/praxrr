import { type PCDCache } from '#pcd/index.ts';
import {
  type LidarrMediaSettingsRow,
  type LidarrNamingRow,
  type QualityDefinitionsConfig,
  type RadarrMediaSettingsRow,
  type RadarrNamingRow,
  type SonarrMediaSettingsRow,
  type SonarrNamingRow,
} from '#shared/pcd/display.ts';
import { type StartupPullArrType, type StartupPullEntityDescriptor } from './types.ts';
import {
  buildStartupMediaSettingsFingerprintFromLocal,
  buildStartupNamingFingerprintFromLocal,
  buildStartupQualityDefinitionsFingerprintFromLocal,
} from './mediaManagementFingerprints.ts';
import * as namingQueries from '#pcd/entities/mediaManagement/naming/read.ts';
import * as mediaSettingsQueries from '#pcd/entities/mediaManagement/media-settings/read.ts';
import {
  getLidarrByName as getLidarrQualityDefinitionsByName,
  getQualityApiMappings,
  getRadarrByName as getRadarrQualityDefinitionsByName,
  getSonarrByName as getSonarrQualityDefinitionsByName,
} from '#pcd/entities/mediaManagement/quality-definitions/read.ts';
import * as qualityDefinitionsQueries from '#pcd/entities/mediaManagement/quality-definitions/read.ts';

function resolveNamingByName(
  cache: PCDCache,
  arrType: StartupPullArrType,
  name: string
): Promise<RadarrNamingRow | SonarrNamingRow | LidarrNamingRow | null> {
  if (arrType === 'radarr') {
    return namingQueries.getRadarrByName(cache, name);
  }

  if (arrType === 'sonarr') {
    return namingQueries.getSonarrByName(cache, name);
  }

  return namingQueries.getLidarrByName(cache, name);
}

function resolveMediaSettingsByName(
  cache: PCDCache,
  arrType: StartupPullArrType,
  name: string
): Promise<RadarrMediaSettingsRow | SonarrMediaSettingsRow | LidarrMediaSettingsRow | null> {
  if (arrType === 'radarr') {
    return mediaSettingsQueries.getRadarrByName(cache, name);
  }

  if (arrType === 'sonarr') {
    return mediaSettingsQueries.getSonarrByName(cache, name);
  }

  return mediaSettingsQueries.getLidarrByName(cache, name);
}

type StartupPullEntityDescriptorOrNull = StartupPullEntityDescriptor | null;

function isStartupPullEntityDescriptor(
  candidate: StartupPullEntityDescriptorOrNull
): candidate is StartupPullEntityDescriptor {
  return candidate !== null;
}

function resolveQualityDefinitionsByName(
  cache: PCDCache,
  arrType: StartupPullArrType,
  name: string
): Promise<QualityDefinitionsConfig | null> {
  if (arrType === 'radarr') {
    return getRadarrQualityDefinitionsByName(cache, name);
  }

  if (arrType === 'sonarr') {
    return getSonarrQualityDefinitionsByName(cache, name);
  }

  return getLidarrQualityDefinitionsByName(cache, name);
}

async function collectStartupNamingCandidates(
  cache: PCDCache,
  databaseId: number,
  arrType: StartupPullArrType
): Promise<readonly StartupPullEntityDescriptor[]> {
  const rows = await namingQueries.list(cache);
  const candidates = await Promise.all(
    rows
      .filter((row) => row.arr_type === arrType)
      .map(async (row) => {
        const localConfig = await resolveNamingByName(cache, arrType, row.name);

        return {
          id: row.name,
          name: row.name,
          section: 'naming',
          arrType,
          databaseId,
          fingerprint: localConfig ? buildStartupNamingFingerprintFromLocal('naming', arrType, localConfig) : null,
        } satisfies StartupPullEntityDescriptor;
      })
  );

  return candidates;
}

async function collectStartupMediaSettingsCandidates(
  cache: PCDCache,
  databaseId: number,
  arrType: StartupPullArrType
): Promise<readonly StartupPullEntityDescriptor[]> {
  const rows = await mediaSettingsQueries.list(cache);
  const candidates: StartupPullEntityDescriptorOrNull[] = await Promise.all(
    rows
      .filter((row) => row.arr_type === arrType)
      .map(async (row) => {
        const localConfig = await resolveMediaSettingsByName(cache, arrType, row.name);
        if (!localConfig) {
          return null;
        }

        return {
          id: row.name,
          name: row.name,
          section: 'mediaSettings',
          arrType,
          databaseId,
          fingerprint: buildStartupMediaSettingsFingerprintFromLocal('mediaSettings', localConfig),
        } satisfies StartupPullEntityDescriptor;
      })
  );

  return candidates.filter(isStartupPullEntityDescriptor);
}

async function collectStartupQualityDefinitionsCandidates(
  cache: PCDCache,
  databaseId: number,
  arrType: StartupPullArrType
): Promise<readonly StartupPullEntityDescriptor[]> {
  const [rows, qualityApiMappings] = await Promise.all([
    qualityDefinitionsQueries.list(cache),
    getQualityApiMappings(cache, arrType).then((lookups) => lookups.qualityToApiName),
  ]);

  const filtered = rows.filter((row) => row.arr_type === arrType);
  const candidates: StartupPullEntityDescriptorOrNull[] = await Promise.all(
    filtered.map(async (row) => {
      const fullConfig = await resolveQualityDefinitionsByName(cache, arrType, row.name);
      if (!fullConfig) {
        return null;
      }

      const fingerprint = buildStartupQualityDefinitionsFingerprintFromLocal(
        'qualityDefinitions',
        fullConfig,
        qualityApiMappings
      );
      if (!fingerprint) {
        return null;
      }

      return {
        id: fullConfig.name,
        name: fullConfig.name,
        section: 'qualityDefinitions',
        arrType,
        databaseId,
        fingerprint,
      } satisfies StartupPullEntityDescriptor;
    })
  );

  return candidates.filter(isStartupPullEntityDescriptor);
}

export async function collectStartupMediaManagementCandidates(
  cache: PCDCache,
  databaseId: number,
  arrType: StartupPullArrType
): Promise<{
  naming: readonly StartupPullEntityDescriptor[];
  mediaSettings: readonly StartupPullEntityDescriptor[];
  qualityDefinitions: readonly StartupPullEntityDescriptor[];
}> {
  const [naming, mediaSettings, qualityDefinitions] = await Promise.all([
    collectStartupNamingCandidates(cache, databaseId, arrType),
    collectStartupMediaSettingsCandidates(cache, databaseId, arrType),
    collectStartupQualityDefinitionsCandidates(cache, databaseId, arrType),
  ]);

  return {
    naming,
    mediaSettings,
    qualityDefinitions,
  };
}
