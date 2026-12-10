import type { ArrInstance } from '#db/queries/arrInstances.ts';
import type { DriftRemediationLink } from '#sync/drift/types.ts';
import { getUnsupportedSyncSectionReason, SYNC_SECTION_ORDER } from '#lib/server/sync/mappings.ts';
import { logger } from '#logger/logger.ts';
import type {
  SyncPreviewEvidenceClass,
  SyncPreviewReviewBinding,
  SyncPreviewReviewInvalidationReason,
} from '#sync/preview/types.ts';
import type { SyncOperationStatus, SyncPreviewSection } from '#sync/syncHistory/types.ts';
import type { ReviewedSyncExecutionDependencies, ReviewedSyncJobResult } from './arrSyncReviewDependencies.ts';

/**
 * Stamp the drift row's `last_remediation_*` back-pointer for a drift-linked reviewed run, at the
 * exact executing instance only (a link for another instance is refused, never redirected). Never
 * throws: a failed audit back-pointer must not turn a completed Arr write into an error.
 */
export function recordDriftRemediationOutcome(
  deps: ReviewedSyncExecutionDependencies,
  link: DriftRemediationLink | undefined,
  instanceId: number,
  status: SyncOperationStatus,
  at: string,
  syncHistoryId: number | null
): void {
  if (!link) return;
  if (link.instanceId !== instanceId) {
    void logger.warn('Drift remediation link does not match the reviewed instance; not recorded', {
      source: 'ArrSyncJob',
      meta: { instanceId, linkInstanceId: link.instanceId },
    });
    return;
  }
  try {
    deps.recordRemediation(instanceId, {
      trigger: link.trigger,
      status,
      signature: link.driftSignature,
      at,
      syncHistoryId,
    });
    deps.publishDriftRowUpdated(instanceId);
  } catch (error) {
    void logger.error('Failed to record drift remediation outcome', {
      source: 'ArrSyncJob',
      meta: { instanceId, error: error instanceof Error ? error.message : String(error) },
    });
  }
}

export function invalidatedReviewedSync(
  reason: SyncPreviewReviewInvalidationReason,
  changedSections: readonly SyncPreviewSection[],
  changedEvidence: readonly SyncPreviewEvidenceClass[] = []
): ReviewedSyncJobResult {
  return {
    kind: 'invalidated',
    reason,
    changedEvidence: Object.freeze([...changedEvidence]),
    changedSections: Object.freeze([...changedSections]),
    outcomes: [],
    syncHistoryId: null,
  };
}

export function isReviewedSectionSubsequence(
  sections: readonly SyncPreviewSection[],
  reviewedSections: readonly SyncPreviewSection[]
): boolean {
  let previousIndex = -1;
  for (const section of sections) {
    const index = reviewedSections.indexOf(section);
    if (index <= previousIndex) return false;
    previousIndex = index;
  }
  return true;
}

export function validateReviewedScope(
  binding: SyncPreviewReviewBinding,
  sections: readonly SyncPreviewSection[],
  instance: ArrInstance | null
): ReviewedSyncJobResult | null {
  if (
    !instance ||
    !instance.enabled ||
    instance.id !== binding.instanceId ||
    instance.type !== binding.arrType ||
    sections.length === 0 ||
    new Set(sections).size !== sections.length ||
    !isReviewedSectionSubsequence(sections, binding.sections) ||
    sections.some(
      (section) =>
        !SYNC_SECTION_ORDER.includes(section) ||
        !binding.sections.includes(section) ||
        !binding.evidence[section] ||
        getUnsupportedSyncSectionReason(binding.arrType, section) !== null
    )
  ) {
    return invalidatedReviewedSync('scope_drift', sections);
  }

  return null;
}
