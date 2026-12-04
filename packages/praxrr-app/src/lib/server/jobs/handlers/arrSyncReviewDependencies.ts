import type { JobHandler, JobHandlerResult } from '../queueTypes.ts';
import { type ArrInstance, arrInstancesQueries } from '$db/queries/arrInstances.ts';
import { arrSyncQueries, type ReviewedSyncClaim } from '$db/queries/arrSync.ts';
import { driftStatusQueries } from '$db/queries/driftStatus.ts';
import { publishDriftRowUpdated } from '$lib/server/events/publish.ts';
import type { DriftRemediationLink } from '$sync/drift/types.ts';
import { type ArrInstanceReviewClient, getArrInstanceReviewClient } from '$arr/arrInstanceClients.ts';
import { detectAndRecordArrVersion } from '$arr/instanceCompatibility.ts';
import type { BaseArrClient } from '$arr/base.ts';
import type { ArrType } from '$arr/types.ts';
import type { BaseSyncer, SectionType } from '$lib/server/sync/types.ts';
import { getSection } from '$lib/server/sync/registry.ts';
import { snapshotService } from '$pcd/snapshots/service.ts';
import { recordSyncHistory } from '$sync/syncHistory/record.ts';
import { generatePreview, type GeneratePreviewWithReviewContextResult } from '$sync/preview/orchestrator.ts';
import type {
  SyncPreviewEvidenceClass,
  SyncPreviewPreparedExecutionContext,
  SyncPreviewReviewBinding,
  SyncPreviewReviewInvalidationReason,
} from '$sync/preview/types.ts';
import type { SyncPreviewSection } from '$sync/syncHistory/types.ts';
import type { SyncEntityOutcome } from '$sync/types.ts';

/**
 * An arr-sync run's result: the job status plus the confirmed per-entity outcomes and the
 * durable Sync History id that exposes them (issue #232). Intersected with (not extending)
 * the {@link JobHandlerResult} discriminated union so it stays assignable to {@link JobHandler}
 * while preserving the failure arm's required `failureCode`.
 */
export type SyncJobResult = JobHandlerResult & {
  outcomes: SyncEntityOutcome[];
  syncHistoryId: number | null;
};

export interface ExecuteReviewedSyncJobInput {
  readonly binding: SyncPreviewReviewBinding;
  readonly sections: readonly SyncPreviewSection[];
  readonly previewId: string;
  readonly expiresAt: string;
  readonly source?: 'manual' | 'system' | 'schedule';
  /**
   * Server-owned drift link from the reviewed preview snapshot (never from a client body). When
   * set, the sync history row is linked to the drift event and the drift row at the link's exact
   * instance gets a `last_remediation_*` back-pointer.
   */
  readonly driftLink?: DriftRemediationLink;
  /** Test-only/adversarial seam after every section matches and before the first side effect. */
  readonly beforeWrite?: () => void | Promise<void>;
  readonly dependencies?: Partial<ReviewedSyncExecutionDependencies>;
}

export type ReviewedSyncJobResult =
  | { readonly kind: 'executed'; readonly result: SyncJobResult }
  | {
      readonly kind: 'claim_conflict';
      readonly outcomes: readonly [];
      readonly syncHistoryId: null;
    }
  | {
      readonly kind: 'expired';
      readonly outcomes: readonly [];
      readonly syncHistoryId: null;
    }
  | {
      readonly kind: 'invalidated';
      readonly reason: SyncPreviewReviewInvalidationReason;
      readonly changedEvidence: readonly SyncPreviewEvidenceClass[];
      readonly changedSections: readonly SyncPreviewSection[];
      readonly outcomes: readonly [];
      readonly syncHistoryId: null;
    };

export interface ReviewedExecutionSyncer extends BaseSyncer {
  setPreparedExecutionContext(context: SyncPreviewPreparedExecutionContext): void;
  clearPreparedExecutionContext(): void;
}

export interface ReviewedSyncExecutionDependencies {
  readonly now: () => number;
  readonly getInstance: (instanceId: number) => ArrInstance | null;
  readonly getReviewClient: (instance: ArrInstance) => Promise<ArrInstanceReviewClient>;
  readonly detectVersion: typeof detectAndRecordArrVersion;
  readonly claimSections: (instanceId: number, sections: readonly SectionType[]) => ReviewedSyncClaim | null;
  readonly releaseSections: (claim: ReviewedSyncClaim) => boolean;
  readonly completeSections: (claim: ReviewedSyncClaim) => boolean;
  readonly failSections: (claim: ReviewedSyncClaim, error: string) => boolean;
  readonly materializeReview: (
    instance: ArrInstance,
    sections: readonly SectionType[],
    sectionConfigs: Readonly<Partial<Record<SyncPreviewSection, unknown>>>,
    client: BaseArrClient
  ) => Promise<GeneratePreviewWithReviewContextResult>;
  readonly createSnapshot: typeof snapshotService.createAutoSnapshot;
  readonly recordHistory: typeof recordSyncHistory;
  readonly recordRemediation: typeof driftStatusQueries.recordRemediation;
  readonly publishDriftRowUpdated: typeof publishDriftRowUpdated;
  readonly getSectionHandler: typeof getSection;
}

export const DEFAULT_REVIEWED_SYNC_DEPENDENCIES: ReviewedSyncExecutionDependencies = {
  now: Date.now,
  getInstance: (instanceId) => arrInstancesQueries.getById(instanceId) ?? null,
  getReviewClient: async (instance) => await getArrInstanceReviewClient(instance.type as ArrType, instance),
  detectVersion: detectAndRecordArrVersion,
  claimSections: (instanceId, sections) => arrSyncQueries.claimReviewedSyncSections(instanceId, sections),
  releaseSections: (claim) => arrSyncQueries.releaseReviewedSyncSections(claim),
  completeSections: (claim) => arrSyncQueries.completeReviewedSyncSections(claim),
  failSections: (claim, error) => arrSyncQueries.failReviewedSyncSections(claim, error),
  materializeReview: (instance, sections, sectionConfigs, client) =>
    generatePreview(
      {
        instance,
        sections: [...sections],
        sectionConfigs: { ...sectionConfigs },
      },
      { captureReviewContext: true, client }
    ),
  createSnapshot: (input) => snapshotService.createAutoSnapshot(input),
  recordHistory: recordSyncHistory,
  recordRemediation: (instanceId, rec) => driftStatusQueries.recordRemediation(instanceId, rec),
  publishDriftRowUpdated,
  getSectionHandler: getSection,
};
