import type { BaseArrClient } from '#arr/base.ts';
import { assertStartupArrType, createAdapterResultEnvelope, incrementCounter } from './shared.ts';
import type { StartupPullInstanceInput } from '../types.ts';
import type { RadarrStartupMatchRunResult } from './radarr/types.ts';
import { collectRemoteSectionSnapshots } from './radarr/fetch.ts';
import { collectRadarrStartupCandidates } from './radarr/candidates.ts';
import { matchRadarrStartupResources } from './radarr/match.ts';

export type { RadarrStartupCandidates, RadarrStartupRemoteSnapshot } from './radarr/types.ts';
export { collectRemoteSectionSnapshots } from './radarr/fetch.ts';
export { matchRadarrStartupResources } from './radarr/match.ts';

async function runRadarrStartupAdapter(
  input: StartupPullInstanceInput,
  client: BaseArrClient
): Promise<RadarrStartupMatchRunResult> {
  assertStartupArrType(input.arrType, 'radarr', 'Cannot run non-Radarr adapter');
  if (input.databaseIds.length === 0) {
    throw new Error('Cannot match startup resources with no database IDs');
  }

  const fetchResult = await collectRemoteSectionSnapshots(client);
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

  const candidates = await collectRadarrStartupCandidates(input.databaseIds);
  return matchRadarrStartupResources(input, fetchResult.snapshot, candidates);
}

export const radarrStartupAdapter = {
  arrType: 'radarr' as const,
  fetch: collectRemoteSectionSnapshots,
  collectCandidates: collectRadarrStartupCandidates,
  match: matchRadarrStartupResources,
  run: runRadarrStartupAdapter,
};
