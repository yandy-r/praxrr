import type { StartupAdapterResultEnvelope } from '../shared.ts';
import type { StartupPullEntityDescriptor, StartupPullMatchResult, StartupPullSection } from '../../types.ts';

export type SonarrStartupFetchFailureKind = 'auth' | 'unreachable' | 'unknown';

export interface SonarrUnsupportedSection {
  readonly section: StartupPullSection;
  readonly reason: string;
}

export interface SonarrStartupRemoteSnapshot {
  readonly supportedSections: readonly StartupPullSection[];
  readonly unsupportedSections: readonly SonarrUnsupportedSection[];
  readonly resources: {
    qualityProfiles: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    delayProfiles: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    naming: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    mediaSettings: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    qualityDefinitions: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
    metadataProfiles: readonly Omit<StartupPullEntityDescriptor, 'databaseId'>[];
  };
}

export interface SonarrStartupFetchFailure {
  readonly success: false;
  readonly kind: SonarrStartupFetchFailureKind;
  readonly statusCode: number | null;
  readonly message: string;
}

export interface SonarrStartupFetchSuccess {
  readonly success: true;
  readonly snapshot: SonarrStartupRemoteSnapshot;
}

export type SonarrStartupFetchResult = SonarrStartupFetchSuccess | SonarrStartupFetchFailure;

export interface SonarrStartupCandidates {
  readonly qualityProfiles: readonly StartupPullEntityDescriptor[];
  readonly delayProfiles: readonly StartupPullEntityDescriptor[];
  readonly naming: readonly StartupPullEntityDescriptor[];
  readonly mediaSettings: readonly StartupPullEntityDescriptor[];
  readonly qualityDefinitions: readonly StartupPullEntityDescriptor[];
  readonly metadataProfiles: readonly StartupPullEntityDescriptor[];
}

export interface SonarrStartupMatchRunResult {
  readonly status: 'success' | 'failed';
  readonly failureKind: SonarrStartupFetchFailureKind | null;
  readonly envelope: StartupAdapterResultEnvelope;
  readonly matches: readonly StartupPullMatchResult[];
  readonly unsupportedSections: readonly SonarrUnsupportedSection[];
}
