import type {
  CanaryArrType,
  CanaryInstanceResult,
  CanaryOutcomeStatus,
  CanaryPartialPolicy,
  CanaryRemainingPreviewEvidence,
  CanaryRolloutDetail,
  CanaryRolloutRow,
  CanaryRolloutStatus,
  CanaryRolloutSummary,
  CanaryTarget,
  CanaryTrigger,
} from '#lib/server/sync/canary/types.ts';
import { buildPreviewFailure } from '#sync/preview/failureReason.ts';
import type { GeneratePreviewResult } from '#sync/preview/orchestrator.ts';
import type { SyncPreviewFailureCode } from '#sync/preview/types.ts';
import { isSyncPreviewArrType } from '#sync/preview/types.ts';
import type { SectionType } from '#sync/types.ts';
import { isRecord } from '#shared/utils/isRecord.ts';
import {
  canonicalFailure,
  decodePreviews,
  fallbackTimestamp,
  isSectionType,
  isValidTimestamp,
} from './previewDecoders.ts';

function parseJsonArray<T>(raw: string): T[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

interface DecodedTargets {
  targets: CanaryTarget[];
  valid: boolean;
}

interface DecodedSections {
  sections: SectionType[] | null;
  valid: boolean;
}

export interface EvidenceContextRow {
  arr_type: string;
  remaining_targets: string;
  sections: string | null;
  started_at: string;
}

/** Decode the authorizing target cohort without the display-only malformed-to-empty fallback. */
export function decodeRemainingTargets(raw: string, arrType: string): DecodedTargets {
  if (!isSyncPreviewArrType(arrType)) {
    return { targets: [], valid: false };
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { targets: [], valid: false };
    }

    const targets: CanaryTarget[] = [];
    const ids = new Set<number>();
    for (const value of parsed) {
      if (
        !isRecord(value) ||
        !Number.isSafeInteger(value.instanceId) ||
        (value.instanceId as number) <= 0 ||
        typeof value.instanceName !== 'string' ||
        value.instanceName.length === 0 ||
        ids.has(value.instanceId as number)
      ) {
        return { targets: [], valid: false };
      }
      const target = {
        instanceId: value.instanceId as number,
        instanceName: value.instanceName,
      };
      ids.add(target.instanceId);
      targets.push(target);
    }
    return { targets, valid: true };
  } catch {
    return { targets: [], valid: false };
  }
}

/** Strictly decode the optional explicit section sequence that evidence must cover. */
export function decodeSections(raw: string | null): DecodedSections {
  if (raw === null) return { sections: null, valid: true };

  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return { sections: null, valid: false };
    const sections: SectionType[] = [];
    const seen = new Set<SectionType>();
    for (const section of value) {
      if (!isSectionType(section) || seen.has(section)) {
        return { sections: null, valid: false };
      }
      seen.add(section);
      sections.push(section);
    }
    return { sections, valid: true };
  } catch {
    return { sections: null, valid: false };
  }
}

function hasExactTargets(previews: readonly GeneratePreviewResult[], targets: readonly CanaryTarget[]): boolean {
  return (
    previews.length === targets.length &&
    previews.every((preview) => targets.some((t) => t.instanceId === preview.instanceId))
  );
}

function hasExactSections(
  previews: readonly GeneratePreviewResult[],
  requestedSections: readonly SectionType[] | null
): boolean {
  return (
    requestedSections === null ||
    requestedSections.length === 0 ||
    previews.every(
      (preview) =>
        preview.sections.length === requestedSections.length &&
        preview.sections.every((section, index) => section === requestedSections[index])
    )
  );
}

function unavailableEvidence(
  arrType: CanaryArrType,
  generatedAt: string,
  code: SyncPreviewFailureCode = 'internalError',
  partialPreviews: GeneratePreviewResult[] = []
): CanaryRemainingPreviewEvidence {
  return {
    version: 1,
    availability: 'unavailable',
    generatedAt: fallbackTimestamp(generatedAt),
    failure: buildPreviewFailure(code, arrType),
    partialPreviews,
  };
}

export function decodeRemainingPreview(
  raw: string | null,
  arrTypeValue: string,
  targets: DecodedTargets,
  requestedSections: DecodedSections,
  fallbackGeneratedAt: string
): CanaryRemainingPreviewEvidence {
  if (!isSyncPreviewArrType(arrTypeValue) || !targets.valid || !requestedSections.valid || raw === null) {
    return unavailableEvidence(isSyncPreviewArrType(arrTypeValue) ? arrTypeValue : 'radarr', fallbackGeneratedAt);
  }
  const arrType = arrTypeValue;

  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value.version !== 1 || !isValidTimestamp(value.generatedAt)) {
      return unavailableEvidence(arrType, fallbackGeneratedAt);
    }

    if (value.availability === 'available') {
      const decoded = decodePreviews(value.previews, arrType, targets.targets);
      if (
        !decoded ||
        !hasExactTargets(decoded.previews, targets.targets) ||
        !hasExactSections(decoded.previews, requestedSections.sections)
      ) {
        return unavailableEvidence(arrType, value.generatedAt);
      }
      if (decoded.hasSectionFailures) {
        return unavailableEvidence(arrType, value.generatedAt, 'sectionErrors', decoded.previews);
      }
      return {
        version: 1,
        availability: 'available',
        generatedAt: value.generatedAt,
        previews: decoded.previews,
      };
    }

    if (value.availability === 'unavailable') {
      const failure = canonicalFailure(value.failure, arrType);
      const decoded = decodePreviews(value.partialPreviews, arrType, targets.targets);
      if (!failure || !decoded) return unavailableEvidence(arrType, value.generatedAt);
      return {
        version: 1,
        availability: 'unavailable',
        generatedAt: value.generatedAt,
        failure,
        partialPreviews: decoded.previews,
      };
    }

    return unavailableEvidence(arrType, value.generatedAt);
  } catch {
    return unavailableEvidence(arrType, fallbackGeneratedAt);
  }
}

export const SUMMARY_COLUMNS = `id, arr_type, status, canary_instance_id, canary_instance_name, canary_status,
	max_batch_size, partial_policy, remaining_targets, rollout_results, trigger,
	started_at, finished_at, created_at, updated_at`;

/**
 * List-row projection. Heavy blobs and `state_token` are NOT exposed;
 * `remainingCount`/`completedCount` derive from the array lengths.
 */
export function rowToSummary(row: CanaryRolloutRow): CanaryRolloutSummary {
  const remainingTargets = decodeRemainingTargets(row.remaining_targets, row.arr_type);
  return {
    id: row.id,
    arrType: row.arr_type as CanaryArrType,
    status: row.status as CanaryRolloutStatus,
    canaryInstanceId: row.canary_instance_id,
    canaryInstanceName: row.canary_instance_name,
    canaryStatus: (row.canary_status as CanaryOutcomeStatus | null) ?? null,
    maxBatchSize: row.max_batch_size,
    partialPolicy: row.partial_policy as CanaryPartialPolicy,
    remainingCount: remainingTargets.targets.length,
    completedCount: parseJsonArray<CanaryInstanceResult>(row.rollout_results).length,
    trigger: row.trigger as CanaryTrigger,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Full detail — decoded blobs and the current `state_token`. */
export function rowToDetail(row: CanaryRolloutRow): CanaryRolloutDetail {
  const remainingTargets = decodeRemainingTargets(row.remaining_targets, row.arr_type);
  const sections = decodeSections(row.sections);
  return {
    id: row.id,
    arrType: row.arr_type as CanaryArrType,
    status: row.status as CanaryRolloutStatus,
    canaryInstanceId: row.canary_instance_id,
    canaryInstanceName: row.canary_instance_name,
    canaryStatus: (row.canary_status as CanaryOutcomeStatus | null) ?? null,
    canarySyncHistoryId: row.canary_sync_history_id,
    sections: sections.sections,
    maxBatchSize: row.max_batch_size,
    partialPolicy: row.partial_policy as CanaryPartialPolicy,
    canaryOutput: row.canary_output,
    canaryError: row.canary_error,
    remainingTargets: remainingTargets.targets,
    remainingPreview: decodeRemainingPreview(
      row.remaining_preview_evidence,
      row.arr_type,
      remainingTargets,
      sections,
      row.started_at
    ),
    batchCursor: row.batch_cursor,
    rolloutResults: parseJsonArray<CanaryInstanceResult>(row.rollout_results),
    trigger: row.trigger as CanaryTrigger,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    stateToken: row.state_token,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
