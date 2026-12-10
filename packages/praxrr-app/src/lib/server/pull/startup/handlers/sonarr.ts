import type { BaseArrClient } from '#arr/base.ts';
import { assertStartupArrType, createAdapterResultEnvelope, incrementCounter } from './shared.ts';
import type { StartupPullInstanceInput } from '../types.ts';
import type { SonarrStartupMatchRunResult } from './sonarr/types.ts';
import { collectRemoteSectionSnapshots } from './sonarr/fetch.ts';
import { collectSonarrStartupCandidates } from './sonarr/candidates.ts';
import { matchSonarrStartupResources } from './sonarr/match.ts';

export type { SonarrStartupCandidates, SonarrStartupRemoteSnapshot } from './sonarr/types.ts';
export { collectRemoteSectionSnapshots } from './sonarr/fetch.ts';
export { matchSonarrStartupResources } from './sonarr/match.ts';

async function runSonarrStartupAdapter(
  input: StartupPullInstanceInput,
  client: BaseArrClient
): Promise<SonarrStartupMatchRunResult> {
  assertStartupArrType(input.arrType, 'sonarr', 'Cannot run non-Sonarr adapter');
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

  const candidates = await collectSonarrStartupCandidates(input.databaseIds);
  return matchSonarrStartupResources(input, fetchResult.snapshot, candidates);
}

export const sonarrStartupAdapter = {
  arrType: 'sonarr' as const,
  fetch: collectRemoteSectionSnapshots,
  collectCandidates: collectSonarrStartupCandidates,
  match: matchSonarrStartupResources,
  run: runSonarrStartupAdapter,
};
