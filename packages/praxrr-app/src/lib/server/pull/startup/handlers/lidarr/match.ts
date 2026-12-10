import {
  assertStartupArrType,
  createAdapterResultEnvelope,
  buildUnsupportedSectionResult,
  incrementCountersFromMatchResult,
} from '../shared.ts';
import { makeStartupMatchNoMatchResult } from '../../matching.ts';
import { shouldSkipStartupDefault } from '../../defaultFilters.ts';
import { buildMatchRequestFromRemoteSnapshot, classifyMediaManagementMatch } from '../../mediaManagement.ts';
import { classifyMetadataProfileMatch } from '../lidarrMetadata.ts';
import type { StartupPullInstanceInput, StartupPullMatchRequest, StartupPullMatchResult } from '../../types.ts';
import { matchDelayProfileByFingerprint, matchManagedStartupProfileByNamespace } from '../../profileMatching.ts';
import type { LidarrStartupCandidates, LidarrStartupMatchRunResult, LidarrStartupRemoteSnapshot } from './types.ts';

function classifyLidarrManagedProfileMatch(input: StartupPullMatchRequest): StartupPullMatchResult {
  const skipDefault = shouldSkipStartupDefault(input.arrType, input.section, input.remote);
  if (skipDefault.skip) {
    return makeStartupMatchNoMatchResult(input, 'default_skip', {
      hasFingerprintAttempt: input.remote.fingerprint !== null,
    });
  }

  const result = matchManagedStartupProfileByNamespace(input);

  if (result.status !== 'matched') {
    return result;
  }

  const matchedCandidate = input.candidates.find((candidate) => candidate.id === result.matchedEntityId);
  if (!matchedCandidate) {
    return result;
  }

  return {
    ...result,
    databaseId: matchedCandidate.databaseId,
    matchedEntityId: matchedCandidate.id,
    matchedEntityName: matchedCandidate.name,
  };
}

function classifyLidarrDelayProfileMatch(input: StartupPullMatchRequest): StartupPullMatchResult {
  const result = matchDelayProfileByFingerprint(input);

  if (result.status !== 'matched') {
    return result;
  }

  const matchedCandidate = input.candidates.find((candidate) => candidate.id === result.matchedEntityId);
  if (!matchedCandidate) {
    return result;
  }

  return {
    ...result,
    databaseId: matchedCandidate.databaseId,
    matchedEntityId: matchedCandidate.id,
    matchedEntityName: matchedCandidate.name,
  };
}

export function matchLidarrStartupResources(
  input: StartupPullInstanceInput,
  snapshot: LidarrStartupRemoteSnapshot,
  candidates: LidarrStartupCandidates
): LidarrStartupMatchRunResult {
  const arrType = assertStartupArrType(input.arrType, 'lidarr', 'Cannot process non-Lidarr instance in Lidarr adapter');
  const envelope = createAdapterResultEnvelope('skipped');
  const matches: StartupPullMatchResult[] = [];
  const fallbackDatabaseId = input.databaseIds[0];
  if (fallbackDatabaseId === undefined) {
    throw new Error('Cannot match startup resources with no database IDs');
  }

  for (const unsupportedSection of snapshot.unsupportedSections) {
    const result = buildUnsupportedSectionResult(input.instanceId, fallbackDatabaseId, unsupportedSection, 'lidarr');
    matches.push(result);
    incrementCountersFromMatchResult(envelope, result);
  }

  for (const section of snapshot.supportedSections) {
    if (section === 'qualityProfiles') {
      for (const remoteProfile of snapshot.resources.qualityProfiles) {
        const remoteSectionProfile = {
          ...remoteProfile,
          databaseId: fallbackDatabaseId,
        };
        const result = classifyLidarrManagedProfileMatch({
          instanceId: input.instanceId,
          databaseId: fallbackDatabaseId,
          section,
          arrType,
          remote: remoteSectionProfile,
          candidates: candidates.qualityProfiles,
        });
        matches.push(result);
        incrementCountersFromMatchResult(envelope, result);
      }
      continue;
    }

    if (section === 'delayProfiles') {
      for (const remoteProfile of snapshot.resources.delayProfiles) {
        const remoteSectionProfile = {
          ...remoteProfile,
          databaseId: fallbackDatabaseId,
        };
        const result = classifyLidarrDelayProfileMatch({
          instanceId: input.instanceId,
          databaseId: fallbackDatabaseId,
          section,
          arrType,
          remote: remoteSectionProfile,
          candidates: candidates.delayProfiles,
        });
        matches.push(result);
        incrementCountersFromMatchResult(envelope, result);
      }
      continue;
    }

    if (section === 'naming') {
      for (const remoteProfile of snapshot.resources.naming) {
        const result = classifyMediaManagementMatch(
          buildMatchRequestFromRemoteSnapshot(
            input.instanceId,
            fallbackDatabaseId,
            'naming',
            arrType,
            remoteProfile,
            candidates.naming
          )
        );
        matches.push(result);
        incrementCountersFromMatchResult(envelope, result);
      }
      continue;
    }

    if (section === 'mediaSettings') {
      for (const remoteProfile of snapshot.resources.mediaSettings) {
        const result = classifyMediaManagementMatch(
          buildMatchRequestFromRemoteSnapshot(
            input.instanceId,
            fallbackDatabaseId,
            'mediaSettings',
            arrType,
            remoteProfile,
            candidates.mediaSettings
          )
        );
        matches.push(result);
        incrementCountersFromMatchResult(envelope, result);
      }
      continue;
    }

    if (section === 'qualityDefinitions') {
      for (const remoteProfile of snapshot.resources.qualityDefinitions) {
        const result = classifyMediaManagementMatch(
          buildMatchRequestFromRemoteSnapshot(
            input.instanceId,
            fallbackDatabaseId,
            'qualityDefinitions',
            arrType,
            remoteProfile,
            candidates.qualityDefinitions
          )
        );
        matches.push(result);
        incrementCountersFromMatchResult(envelope, result);
      }
      continue;
    }

    if (section === 'metadataProfiles') {
      for (const remoteProfile of snapshot.resources.metadataProfiles) {
        const remoteMetadataProfile = {
          ...remoteProfile,
          databaseId: fallbackDatabaseId,
        };
        const result = classifyMetadataProfileMatch({
          instanceId: input.instanceId,
          databaseId: fallbackDatabaseId,
          section,
          arrType,
          remote: remoteMetadataProfile,
          candidates: candidates.metadataProfiles,
        });
        matches.push(result);
        incrementCountersFromMatchResult(envelope, result);
      }
      continue;
    }
  }

  envelope.status = matches.length === 0 ? 'skipped' : envelope.counters.failed > 0 ? 'failure' : 'success';

  return {
    status: envelope.status === 'failure' ? 'failed' : 'success',
    failureKind: null,
    envelope,
    matches,
    unsupportedSections: snapshot.unsupportedSections,
  };
}
