import type { StartupAdapterResultEnvelope } from '../shared.ts';
import type { StartupPullEntityDescriptor, StartupPullMatchResult, StartupPullSection } from '../../types.ts';

export type RadarrStartupFetchFailureKind = 'auth' | 'unreachable' | 'unknown';

export interface RadarrUnsupportedSection {
  readonly section: StartupPullSection;
  readonly reason: string;
}

export interface RadarrStartupRemoteSnapshot {
  readonly supportedSections: readonly StartupPullSection[];
  readonly unsupportedSections: readonly RadarrUnsupportedSection[];
  readonly resources: {
    readonly qualityProfiles: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    readonly delayProfiles: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    readonly naming: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    readonly mediaSettings: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    readonly qualityDefinitions: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    readonly metadataProfiles: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
  };
}

export interface RadarrStartupFetchFailure {
  readonly success: false;
  readonly kind: RadarrStartupFetchFailureKind;
  readonly statusCode: number | null;
  readonly message: string;
}

export interface RadarrStartupFetchSuccess {
  readonly success: true;
  readonly snapshot: RadarrStartupRemoteSnapshot;
}

export type RadarrStartupFetchResult = RadarrStartupFetchSuccess | RadarrStartupFetchFailure;

export interface RadarrStartupCandidates {
  readonly qualityProfiles: readonly StartupPullEntityDescriptor[];
  readonly delayProfiles: readonly StartupPullEntityDescriptor[];
  readonly naming: readonly StartupPullEntityDescriptor[];
  readonly mediaSettings: readonly StartupPullEntityDescriptor[];
  readonly qualityDefinitions: readonly StartupPullEntityDescriptor[];
  readonly metadataProfiles: readonly StartupPullEntityDescriptor[];
}

export interface RadarrStartupMatchRunResult {
  readonly status: 'success' | 'failed';
  readonly failureKind: RadarrStartupFetchFailureKind | null;
  readonly envelope: StartupAdapterResultEnvelope;
  readonly matches: readonly StartupPullMatchResult[];
  readonly unsupportedSections: readonly RadarrUnsupportedSection[];
}
