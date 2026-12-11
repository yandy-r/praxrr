import type { BaseArrClient } from '#arr/base.ts';
import { assertStartupArrType, createAdapterResultEnvelope, incrementCounter } from './shared.ts';
import type { StartupPullInstanceInput } from '../types.ts';
import type { LidarrStartupMatchRunResult } from './lidarr/types.ts';
import { collectRemoteSectionSnapshots } from './lidarr/fetch.ts';
import type { StartupFetchRetryOptions } from './fetchRetry.ts';
import { collectLidarrStartupCandidates } from './lidarr/candidates.ts';
import { matchLidarrStartupResources } from './lidarr/match.ts';

export type { LidarrStartupCandidates, LidarrStartupRemoteSnapshot } from './lidarr/types.ts';
export { collectRemoteSectionSnapshots } from './lidarr/fetch.ts';
export { matchLidarrStartupResources } from './lidarr/match.ts';

async function runLidarrStartupAdapter(
  input: StartupPullInstanceInput,
  client: BaseArrClient,
  options: { signal?: AbortSignal } = {}
): Promise<LidarrStartupMatchRunResult> {
  assertStartupArrType(input.arrType, 'lidarr', 'Cannot run non-Lidarr adapter');
  if (input.databaseIds.length === 0) {
    throw new Error('Cannot match startup resources with no database IDs');
  }

  const retryOptions: StartupFetchRetryOptions = { signal: options.signal };
  const fetchResult = await collectRemoteSectionSnapshots(client, retryOptions);

  if (!fetchResult.success) {
    const envelope = createAdapterResultEnvelope('failure');
    incrementCounter(envelope, 'failed');
    envelope.error = `${fetchResult.message} (${fetchResult.kind})`;

    return {
      status: 'failed',
      failureKind: fetchResult.kind,
      envelope,
      matches: [],
      unsupportedSections: [],
    };
  }

  const candidates = await collectLidarrStartupCandidates(input.databaseIds);
  return matchLidarrStartupResources(input, fetchResult.snapshot, candidates);
}

export const lidarrStartupAdapter = {
  arrType: 'lidarr' as const,
  fetch: collectRemoteSectionSnapshots,
  collectCandidates: collectLidarrStartupCandidates,
  match: matchLidarrStartupResources,
  run: runLidarrStartupAdapter,
} as const;
