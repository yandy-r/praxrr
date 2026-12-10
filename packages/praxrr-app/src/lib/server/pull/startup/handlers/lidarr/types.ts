import type { StartupAdapterResultEnvelope } from '../shared.ts';
import type { StartupPullEntityDescriptor, StartupPullMatchResult, StartupPullSection } from '../../types.ts';

export type LidarrStartupFetchFailureKind = 'auth' | 'unreachable' | 'unknown';

export interface LidarrUnsupportedSection {
  readonly section: StartupPullSection;
  readonly reason: string;
}

export interface LidarrStartupRemoteSnapshot {
  readonly supportedSections: readonly StartupPullSection[];
  readonly unsupportedSections: readonly LidarrUnsupportedSection[];
  readonly resources: {
    readonly qualityProfiles: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    readonly delayProfiles: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    readonly naming: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    readonly mediaSettings: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    readonly qualityDefinitions: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    readonly metadataProfiles: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
  };
}

export interface LidarrStartupFetchFailure {
  readonly success: false;
  readonly kind: LidarrStartupFetchFailureKind;
  readonly statusCode: number | null;
  readonly message: string;
}

export interface LidarrStartupFetchSuccess {
  readonly success: true;
  readonly snapshot: LidarrStartupRemoteSnapshot;
}

export type LidarrStartupFetchResult = LidarrStartupFetchSuccess | LidarrStartupFetchFailure;

export interface LidarrStartupCandidates {
  readonly qualityProfiles: readonly StartupPullEntityDescriptor[];
  readonly delayProfiles: readonly StartupPullEntityDescriptor[];
  readonly naming: readonly StartupPullEntityDescriptor[];
  readonly mediaSettings: readonly StartupPullEntityDescriptor[];
  readonly qualityDefinitions: readonly StartupPullEntityDescriptor[];
  readonly metadataProfiles: readonly StartupPullEntityDescriptor[];
}

export interface LidarrStartupMatchRunResult {
  readonly status: 'success' | 'failed';
  readonly failureKind: LidarrStartupFetchFailureKind | null;
  readonly envelope: StartupAdapterResultEnvelope;
  readonly matches: readonly StartupPullMatchResult[];
  readonly unsupportedSections: readonly LidarrUnsupportedSection[];
}
