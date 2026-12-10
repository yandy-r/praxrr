import {
  assertStartupArrType,
  createAdapterResultEnvelope,
  buildUnsupportedSectionResult,
  incrementCountersFromMatchResult,
} from '../shared.ts';
import type {
  StartupPullArrType,
  StartupPullEntityDescriptor,
  StartupPullInstanceInput,
  StartupPullMatchResult,
  StartupPullSection,
} from '../../types.ts';
import { buildMatchRequestFromRemoteSnapshot, classifyMediaManagementMatch } from '../../mediaManagement.ts';
import { makeStartupMatchNoMatchResult } from '../../matching.ts';
import { shouldSkipStartupDefault } from '../../defaultFilters.ts';
import { matchDelayProfileByFingerprint, matchManagedStartupProfileByNamespace } from '../../profileMatching.ts';
import type { SonarrStartupCandidates, SonarrStartupMatchRunResult, SonarrStartupRemoteSnapshot } from './types.ts';

function buildSectionMatchRequest(
  instanceId: number,
  databaseId: number,
  section: Extract<StartupPullSection, 'qualityProfiles' | 'delayProfiles'>,
  arrType: StartupPullArrType,
  remote: Omit<StartupPullEntityDescriptor, 'databaseId'>,
  candidates: readonly StartupPullEntityDescriptor[]
): StartupPullMatchResult {
  const request = {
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

  if (section === 'qualityProfiles') {
    const skip = shouldSkipStartupDefault(request.arrType, request.section, request.remote);
    if (skip.skip) {
      return makeStartupMatchNoMatchResult(request, 'default_skip', {
        hasFingerprintAttempt: remote.fingerprint !== null,
      });
    }
  }

  const result =
    section === 'qualityProfiles'
      ? matchManagedStartupProfileByNamespace(request)
      : matchDelayProfileByFingerprint(request);

  if (result.status !== 'matched') {
    return result;
  }

  const matchedCandidate = candidates.find((candidate) => candidate.id === result.matchedEntityId);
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

export function matchSonarrStartupResources(
  input: StartupPullInstanceInput,
  snapshot: SonarrStartupRemoteSnapshot,
  candidates: SonarrStartupCandidates
): SonarrStartupMatchRunResult {
  const arrType = assertStartupArrType(input.arrType, 'sonarr', 'Cannot process non-Sonarr instance in sonarr adapter');
  const envelope = createAdapterResultEnvelope('skipped');
  const matches: StartupPullMatchResult[] = [];
  const fallbackDatabaseId = input.databaseIds[0];
  if (fallbackDatabaseId === undefined) {
    throw new Error('Cannot match startup resources with no database IDs');
  }

  for (const unsupported of snapshot.unsupportedSections) {
    const result = buildUnsupportedSectionResult(input.instanceId, fallbackDatabaseId, unsupported, 'sonarr');
    matches.push(result);
    incrementCountersFromMatchResult(envelope, result);
  }

  for (const section of snapshot.supportedSections) {
    if (section === 'qualityProfiles') {
      for (const remoteProfile of snapshot.resources.qualityProfiles) {
        const result = buildSectionMatchRequest(
          input.instanceId,
          fallbackDatabaseId,
          'qualityProfiles',
          arrType,
          remoteProfile,
          candidates.qualityProfiles
        );
        matches.push(result);
        incrementCountersFromMatchResult(envelope, result);
      }

      continue;
    }

    if (section === 'delayProfiles') {
      for (const remoteProfile of snapshot.resources.delayProfiles) {
        const result = buildSectionMatchRequest(
          input.instanceId,
          fallbackDatabaseId,
          'delayProfiles',
          arrType,
          remoteProfile,
          candidates.delayProfiles
        );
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
