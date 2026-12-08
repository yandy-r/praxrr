import { jobQueueRegistry } from '../queueRegistry.ts';
import type { ArrInstance } from '#db/queries/arrInstances.ts';
import type { ReviewedSyncClaim } from '#db/queries/arrSync.ts';
import type { DriftRemediationLink } from '#sync/drift/types.ts';
import type { BaseArrClient } from '#arr/base.ts';
import type { SectionType } from '#lib/server/sync/types.ts';
import {
  getUnsupportedSyncSectionReason,
  resolveSyncSectionAvailability,
  SYNC_SECTION_ORDER,
} from '#lib/server/sync/mappings.ts';
import { logger } from '#logger/logger.ts';
import { deriveSyncHistoryStatus, flattenSyncPreviewChanges } from '#sync/syncHistory/record.ts';
import {
  buildSyncPreviewReviewBinding,
  buildSyncPreviewTargetHash,
  compareReviewedEvidence,
  syncPreviewReviewTarget,
} from '#sync/preview/reviewBinding.ts';
import type { GeneratePreviewWithReviewContextResult } from '#sync/preview/orchestrator.ts';
import type {
  ReviewedEvidenceComparison,
  SyncPreviewEvidenceClass,
  SyncPreviewReviewBinding,
  SyncPreviewReviewInvalidationReason,
  SyncPreviewReviewTargetInput,
} from '#sync/preview/types.ts';
import type { SyncOperationStatus, SyncPreviewSection, SyncSectionResult } from '#sync/syncHistory/types.ts';
import { classifySyncFailure, GENERIC_SYNC_ERROR_TEXT } from '#sync/syncHistoryFailure.ts';
import type { SyncEntityOutcome } from '#sync/types.ts';
import { arrSyncHandler } from './arrSyncQueued.ts';
import { setSectionsStatusPending } from './arrSyncSections.ts';
import { collectReviewedSnapshotDatabaseIds } from './arrSyncSnapshots.ts';
import {
  DEFAULT_REVIEWED_SYNC_DEPENDENCIES,
  type ExecuteReviewedSyncJobInput,
  type ReviewedExecutionSyncer,
  type ReviewedSyncExecutionDependencies,
  type ReviewedSyncJobResult,
  type SyncJobResult,
} from './arrSyncReviewDependencies.ts';

export type {
  ExecuteReviewedSyncJobInput,
  ReviewedSyncExecutionDependencies,
  ReviewedSyncJobResult,
  SyncJobResult,
} from './arrSyncReviewDependencies.ts';
export { getSectionsInProgress, setSectionStatusPending, setSectionsStatusPending } from './arrSyncSections.ts';
export { __testOnly } from './arrSyncSnapshots.ts';

// Register sync handlers
import '#lib/server/sync/qualityProfiles/handler.ts';
import '#lib/server/sync/delayProfiles/handler.ts';
import '#lib/server/sync/mediaManagement/handler.ts';
import '#lib/server/sync/metadataProfiles/handler.ts';

export async function executeSyncJob(
  instanceId: number,
  sections: readonly SectionType[],
  source: 'manual' | 'system' | 'schedule' = 'manual',
  previewId?: string
): Promise<SyncJobResult> {
  setSectionsStatusPending(instanceId, sections);

  const now = new Date().toISOString();
  const payload = sections.length === 0 ? { instanceId, previewId } : { instanceId, sections, previewId };

  return arrSyncHandler({
    id: 0,
    jobType: 'arr.sync',
    status: 'queued',
    runAt: now,
    payload,
    source,
    dedupeKey: null,
    cooldownUntil: null,
    attempts: 0,
    startedAt: null,
    finishedAt: null,
    createdAt: now,
    updatedAt: now,
  } as Parameters<typeof arrSyncHandler>[0]);
}

/**
 * Stamp the drift row's `last_remediation_*` back-pointer for a drift-linked reviewed run, at the
 * exact executing instance only (a link for another instance is refused, never redirected). Never
 * throws: a failed audit back-pointer must not turn a completed Arr write into an error.
 */
function recordDriftRemediationOutcome(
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

function invalidatedReviewedSync(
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

function isReviewedSectionSubsequence(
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

function validateReviewedScope(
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

/**
 * Revalidate and execute an exact reviewed preview subset.
 *
 * Every selected section is claimed and re-materialized before snapshots, history capture,
 * confirmed outcomes, or Arr writes. The prepared contexts narrow the remaining external Arr
 * race, but Arr does not expose a common conditional-write contract across all supported apps.
 */
export async function executeReviewedSyncJob(input: ExecuteReviewedSyncJobInput): Promise<ReviewedSyncJobResult> {
  const deps: ReviewedSyncExecutionDependencies = {
    ...DEFAULT_REVIEWED_SYNC_DEPENDENCIES,
    ...input.dependencies,
  };
  const sections = Object.freeze([...input.sections]);
  const initialInstance = deps.getInstance(input.binding.instanceId);
  const initialScopeFailure = validateReviewedScope(input.binding, sections, initialInstance);
  if (initialScopeFailure) return initialScopeFailure;

  let claim: ReviewedSyncClaim | null;
  try {
    claim = deps.claimSections(input.binding.instanceId, sections);
  } catch {
    return invalidatedReviewedSync('unverifiable_review', sections);
  }
  if (!claim) {
    return { kind: 'claim_conflict', outcomes: [], syncHistoryId: null };
  }

  const expiresAtMs = Date.parse(input.expiresAt);
  if (!Number.isFinite(expiresAtMs)) {
    deps.releaseSections(claim);
    return invalidatedReviewedSync('unverifiable_review', sections);
  }
  if (deps.now() >= expiresAtMs) {
    deps.releaseSections(claim);
    return { kind: 'expired', outcomes: [], syncHistoryId: null };
  }

  const instance = deps.getInstance(input.binding.instanceId);
  const claimedScopeFailure = validateReviewedScope(input.binding, sections, instance);
  if (claimedScopeFailure || !instance) {
    deps.releaseSections(claim);
    return claimedScopeFailure ?? invalidatedReviewedSync('scope_drift', sections);
  }

  let client: BaseArrClient | null = null;
  let target: SyncPreviewReviewTargetInput;
  let materialized: GeneratePreviewWithReviewContextResult;
  try {
    const reviewClient = await deps.getReviewClient(instance);
    client = reviewClient.client;
    target = syncPreviewReviewTarget(instance, reviewClient.credentialIdentity);
    const currentTargetHash = await buildSyncPreviewTargetHash({
      instanceId: instance.id,
      arrType: input.binding.arrType,
      target,
    });
    if (currentTargetHash !== input.binding.targetHash) {
      deps.releaseSections(claim);
      client.close();
      return invalidatedReviewedSync('scope_drift', sections);
    }
    const detected = await deps.detectVersion(instance.id, instance.type, client);
    const detectedVersion = detected?.detectedVersion ?? instance.detected_version;
    const unavailable = sections.filter(
      (section) =>
        resolveSyncSectionAvailability(input.binding.arrType, section, detectedVersion).status === 'unavailable'
    );
    if (unavailable.length > 0) {
      deps.releaseSections(claim);
      client.close();
      return invalidatedReviewedSync('scope_drift', unavailable);
    }

    materialized = await deps.materializeReview(instance, sections, input.binding.sectionConfigs, client);
  } catch {
    deps.releaseSections(claim);
    client?.close();
    return invalidatedReviewedSync('unverifiable_review', sections);
  }

  let comparison: ReviewedEvidenceComparison;
  try {
    const actualBinding = await buildSyncPreviewReviewBinding({
      instanceId: instance.id,
      arrType: input.binding.arrType,
      target,
      sections,
      sectionConfigs: materialized.reviewContext.sectionConfigs,
      evidence: materialized.reviewContext.evidence,
    });
    comparison = compareReviewedEvidence(input.binding, actualBinding, sections);
  } catch (error) {
    // The response stays an opaque `unverifiable_review`; only the error class and message are
    // logged so a canonicalization regression is diagnosable. Evidence values are never logged.
    void logger.warn('Reviewed sync binding rebuild failed; treating review as unverifiable', {
      source: 'SyncReview',
      meta: {
        previewId: input.previewId,
        instanceId: instance.id,
        sections: [...sections],
        errorName: error instanceof Error ? error.name : typeof error,
        errorMessage: error instanceof Error ? error.message.slice(0, 500) : 'non-Error value thrown',
      },
    });
    comparison = {
      kind: 'invalidated',
      reason: 'unverifiable_review',
      changedEvidence: [],
      changedSections: sections,
    };
  }

  if (comparison.kind === 'invalidated') {
    deps.releaseSections(claim);
    client.close();
    return {
      kind: 'invalidated',
      reason: comparison.reason,
      changedEvidence: comparison.changedEvidence,
      changedSections: comparison.changedSections,
      outcomes: [],
      syncHistoryId: null,
    };
  }

  const preparedContexts = materialized.reviewContext.preparedExecutionContexts;
  if (
    sections.some((section) => {
      const context = preparedContexts[section];
      return !context || context.section !== section;
    })
  ) {
    deps.releaseSections(claim);
    client.close();
    return invalidatedReviewedSync('unverifiable_review', sections);
  }

  const sectionResults: SyncSectionResult[] = [];
  const allOutcomes: SyncEntityOutcome[] = [];
  const results: string[] = [];
  let itemsSynced = 0;
  let failures = 0;
  let ranSections = 0;
  let sideEffectsStarted = false;
  let remediationRecorded = false;

  try {
    await input.beforeWrite?.();

    // Materialization and its prepared-context validation may take long enough for the review
    // receipt to expire. Re-check the authoritative deadline at the final pre-side-effect
    // boundary so an expired review cannot create snapshots/history/outcomes or reach Arr writes.
    if (deps.now() >= expiresAtMs) {
      deps.releaseSections(claim);
      return { kind: 'expired', outcomes: [], syncHistoryId: null };
    }

    const startedAt = new Date(deps.now()).toISOString();
    for (const databaseId of collectReviewedSnapshotDatabaseIds(preparedContexts, sections)) {
      sideEffectsStarted = true;
      await deps.createSnapshot({
        databaseId,
        trigger: 'sync',
        targetInstanceIds: [instance.id],
      });
    }

    // The reviewed materialization is the authoritative, config-bound pre-write diff. Reusing it
    // keeps history aligned with the evidence that was revalidated and avoids a second PCD/Arr
    // preview pass (and its additional network reads) at the execution boundary.
    const changes = flattenSyncPreviewChanges(materialized.preview);
    for (const section of sections) {
      const handler = deps.getSectionHandler(section);
      const context = preparedContexts[section]!;
      const syncer = handler.createSyncer(client, instance) as ReviewedExecutionSyncer;
      ranSections += 1;
      try {
        syncer.setPreparedExecutionContext(context);
        sideEffectsStarted = true;
        const result = await syncer.sync();
        allOutcomes.push(...result.outcomes);
        itemsSynced += result.itemsSynced;
        if (result.success) {
          const failedEntities = result.outcomes.filter((outcome) => outcome.status === 'failed').length;
          results.push(
            failedEntities > 0
              ? `${section}: ${result.itemsSynced} item(s), ${failedEntities} entity failure(s)`
              : `${section}: ${result.itemsSynced} item(s)`
          );
          sectionResults.push({
            section,
            status: 'success',
            itemsSynced: result.itemsSynced,
            error: null,
            failedProfiles: result.failedProfiles,
          });
        } else {
          failures += 1;
          results.push(`${section}: failed`);
          sectionResults.push({
            section,
            status: 'failed',
            itemsSynced: result.itemsSynced,
            error: result.error ?? GENERIC_SYNC_ERROR_TEXT,
            failedProfiles: result.failedProfiles,
          });
        }
      } catch (error) {
        const failure = classifySyncFailure(error);
        failures += 1;
        results.push(`${section}: failed`);
        sectionResults.push({
          section,
          status: 'failed',
          itemsSynced: 0,
          error: failure.message,
          errorCode: failure.code,
        });
        await logger.error('Reviewed sync section failed', {
          source: 'ArrSyncJob',
          meta: {
            instanceId: instance.id,
            section,
            ...failure.protectedDetails,
          },
        });
      } finally {
        syncer.clearPreparedExecutionContext();
        syncer.clearPreviewConfig();
      }
    }

    const historyStatus = deriveSyncHistoryStatus(ranSections, failures, sectionResults, allOutcomes);
    const finishedAt = new Date(deps.now()).toISOString();
    sideEffectsStarted = true;
    const syncHistoryId = deps.recordHistory({
      arrInstanceId: instance.id,
      instanceName: instance.name,
      arrType: input.binding.arrType,
      jobId: null,
      trigger: input.source ?? 'manual',
      triggerEvent: null,
      sectionsAttempted: [...sections],
      status: historyStatus,
      sectionsRun: ranSections,
      itemsSynced,
      failureCount: failures,
      sectionResults,
      changes,
      entityOutcomes: allOutcomes,
      previewId: input.previewId,
      error: failures > 0 ? results.join(', ') : null,
      startedAt,
      finishedAt,
      durationMs: Date.parse(finishedAt) - Date.parse(startedAt),
      driftLink: input.driftLink ?? null,
    });
    recordDriftRemediationOutcome(deps, input.driftLink, instance.id, historyStatus, finishedAt, syncHistoryId);
    remediationRecorded = true;
    const hasFailedOutcome = allOutcomes.some((outcome) => outcome.status === 'failed');
    const failed = failures > 0 || hasFailedOutcome;
    if (failed) {
      deps.failSections(claim, results.join(', ') || 'Reviewed sync failed');
    } else {
      deps.completeSections(claim);
    }

    const output = results.join(', ');
    if (failed) {
      return {
        kind: 'executed',
        result: {
          status: 'failure',
          failureCode: 'upstream',
          output,
          outcomes: allOutcomes,
          syncHistoryId,
        },
      };
    }

    return {
      kind: 'executed',
      result: {
        status: ranSections === 0 ? 'skipped' : 'success',
        output,
        outcomes: allOutcomes,
        syncHistoryId,
      },
    };
  } catch (error) {
    const failure = classifySyncFailure(error);
    await logger.error('Reviewed sync execution failed', {
      source: 'ArrSyncJob',
      meta: { instanceId: instance.id, sections, ...failure.protectedDetails },
    });
    if (sideEffectsStarted) {
      if (!remediationRecorded) {
        recordDriftRemediationOutcome(
          deps,
          input.driftLink,
          instance.id,
          'failed',
          new Date(deps.now()).toISOString(),
          null
        );
      }
      deps.failSections(claim, 'Reviewed sync execution failed');
    } else {
      deps.releaseSections(claim);
    }
    return {
      kind: 'executed',
      result: {
        status: 'failure',
        failureCode: 'upstream',
        output: failure.message,
        outcomes: allOutcomes,
        syncHistoryId: null,
      },
    };
  } finally {
    client.close();
  }
}

jobQueueRegistry.register('arr.sync', arrSyncHandler);
jobQueueRegistry.register('arr.sync.qualityProfiles', arrSyncHandler);
jobQueueRegistry.register('arr.sync.delayProfiles', arrSyncHandler);
jobQueueRegistry.register('arr.sync.mediaManagement', arrSyncHandler);
jobQueueRegistry.register('arr.sync.metadataProfiles', arrSyncHandler);
