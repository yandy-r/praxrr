import type { ArrMediaManagementConfig, ArrNamingConfig, ArrQualityDefinition } from '#arr/types.ts';
import {
  type StartupPullArrType,
  type StartupPullEntityDescriptor,
  type StartupPullMatchRequest,
  type StartupPullMatchResult,
  type StartupPullMatchReason,
} from './types.ts';
import { shouldSkipStartupDefault } from './defaultFilters.ts';
import { matchStartupEntity, makeStartupMatchNoMatchResult } from './matching.ts';
import {
  type MediaManagementSection,
  buildStartupMediaSettingsFingerprintFromArr,
  buildStartupNamingFingerprintFromArr,
  buildStartupQualityDefinitionsFingerprintFromArr,
} from './mediaManagementFingerprints.ts';

export {
  buildStartupMediaSettingsFingerprintFromArr,
  buildStartupMediaSettingsFingerprintFromLocal,
  buildStartupNamingFingerprintFromArr,
  buildStartupNamingFingerprintFromLocal,
  buildStartupQualityDefinitionsFingerprintFromArr,
  buildStartupQualityDefinitionsFingerprintFromLocal,
} from './mediaManagementFingerprints.ts';
export { collectStartupMediaManagementCandidates } from './mediaManagementCandidates.ts';

export function buildMatchRequestFromRemoteSnapshot(
  instanceId: number,
  databaseId: number,
  section: MediaManagementSection,
  arrType: StartupPullArrType,
  remote: Omit<StartupPullEntityDescriptor, 'databaseId'>,
  candidates: readonly StartupPullEntityDescriptor[]
): StartupPullMatchRequest {
  return {
    instanceId,
    databaseId,
    section,
    arrType,
    remote: {
      ...remote,
      databaseId,
    },
    candidates,
  };
}

export function buildRemoteNamingSnapshot(
  arrType: StartupPullArrType,
  config: ArrNamingConfig,
  fallbackId = 'naming'
): Omit<StartupPullEntityDescriptor, 'databaseId'> {
  return {
    id: config.id,
    name: fallbackId,
    section: 'naming',
    arrType,
    fingerprint: buildStartupNamingFingerprintFromArr('naming', arrType, config),
  };
}

export function buildRemoteMediaSettingsSnapshot(
  config: ArrMediaManagementConfig,
  arrType: StartupPullArrType
): Omit<StartupPullEntityDescriptor, 'databaseId'> {
  return {
    id: config.id,
    name: 'mediaManagement',
    section: 'mediaSettings',
    arrType,
    fingerprint: buildStartupMediaSettingsFingerprintFromArr('mediaSettings', config),
  };
}

export function buildRemoteQualityDefinitionsSnapshot(
  definitions: readonly ArrQualityDefinition[],
  arrType: StartupPullArrType
): Omit<StartupPullEntityDescriptor, 'databaseId'> {
  return {
    id: 'qualityDefinitions',
    name: 'qualityDefinitions',
    section: 'qualityDefinitions',
    arrType,
    fingerprint: buildStartupQualityDefinitionsFingerprintFromArr('qualityDefinitions', definitions),
  };
}

export function classifyMediaManagementMatch(request: StartupPullMatchRequest): StartupPullMatchResult {
  const skipDefault = shouldSkipStartupDefault(request.arrType, request.section, request.remote);
  if (skipDefault.skip) {
    return makeStartupMatchNoMatchResult(request, 'default_skip' satisfies StartupPullMatchReason, {
      hasFingerprintAttempt: request.remote.fingerprint !== null,
    });
  }

  const result = matchStartupEntity(request, {
    normalizeName: (name) => name,
  });

  if (result.status !== 'matched') {
    return result;
  }

  const matchedCandidate = request.candidates.find((candidate) => candidate.id === result.matchedEntityId);
  if (!matchedCandidate) {
    return result;
  }

  if (matchedCandidate.databaseId === request.databaseId) {
    return result;
  }

  return {
    ...result,
    databaseId: matchedCandidate.databaseId,
    matchedEntityId: matchedCandidate.id,
    matchedEntityName: matchedCandidate.name,
  };
}
