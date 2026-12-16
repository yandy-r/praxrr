import { arrInstancesQueries } from '#db/queries/arrInstances.ts';
import { isSyncSectionSupported } from '#lib/server/sync/mappings.ts';
import { isArrAppType, supportsArrSyncSurface, type ArrSyncSurface } from '#shared/arr/capabilities.ts';
import { jobQueueQueries } from '#db/queries/jobQueue.ts';
import { canaryRolloutQueries } from '#db/queries/canaryRollouts.ts';
import { driftRemediationPolicyQueries } from '#db/queries/driftRemediationPolicy.ts';
import { isSyncPreviewArrType } from '#sync/preview/types.ts';
import type { ArrSyncSection, JobQueueRecord, JobType } from '#jobs/queueTypes.ts';

const METADATA_PROFILES_SURFACE: ArrSyncSurface = 'metadata_profiles';
const METADATA_PROFILES_SECTION = 'metadataProfiles';
export const METADATA_PROFILE_UNSUPPORTED_ERROR = 'Metadata profile sync is supported only for Lidarr instances';

export function supportsMetadataProfiles(instanceType: string): boolean {
  if (!isArrAppType(instanceType)) {
    return false;
  }

  return (
    supportsArrSyncSurface(instanceType, METADATA_PROFILES_SURFACE) &&
    isSyncSectionSupported(instanceType, METADATA_PROFILES_SECTION)
  );
}

const ARR_SYNC_SECTIONS: readonly ArrSyncSection[] = [
  'qualityProfiles',
  'delayProfiles',
  'mediaManagement',
  'metadataProfiles',
];

/** Queue job types that execute Arr sync sections for one instance (`payload.instanceId`). */
const ARR_SYNC_SECTION_JOB_TYPES: ReadonlyMap<JobType, ArrSyncSection> = new Map<JobType, ArrSyncSection>([
  ['arr.sync.qualityProfiles', 'qualityProfiles'],
  ['arr.sync.delayProfiles', 'delayProfiles'],
  ['arr.sync.mediaManagement', 'mediaManagement'],
  ['arr.sync.metadataProfiles', 'metadataProfiles'],
]);
const ARR_SYNC_JOB_TYPES: readonly JobType[] = ['arr.sync', ...ARR_SYNC_SECTION_JOB_TYPES.keys()];

type SectionStatusMap = Record<ArrSyncSection, string>;

function isArrSyncSection(value: unknown): value is ArrSyncSection {
  return ARR_SYNC_SECTIONS.some((section) => section === value);
}

/** Sections a queued `arr.sync*` job will run; mirrors the arrSync handler's section resolution. */
function resolveJobSections(job: JobQueueRecord): readonly ArrSyncSection[] {
  const mapped = ARR_SYNC_SECTION_JOB_TYPES.get(job.jobType);
  if (mapped) return [mapped];
  if (job.jobType !== 'arr.sync') return [];

  const payload: Record<string, unknown> = job.payload;
  const raw = payload.sections ?? payload.section;
  const requested = Array.isArray(raw) ? raw.filter(isArrSyncSection) : isArrSyncSection(raw) ? [raw] : [];
  return requested.length > 0 ? requested : ARR_SYNC_SECTIONS;
}

function isDueQueuedJob(job: JobQueueRecord, now: number): boolean {
  if (job.status !== 'queued') return false;
  const runAt = Date.parse(job.runAt);
  return !Number.isFinite(runAt) || runAt <= now;
}

/**
 * Sections a running (or queued and due) `sync.canary.rollout` job covers on this instance. The
 * rollout handler syncs `remainingTargets[batchCursor, batchCursor + maxBatchSize)` through
 * `executeSyncJob`, which marks sections pending without a per-instance queue row; the cursor only
 * advances after the batch finishes, so the current slice is exactly the in-flight batch.
 */
function resolveCanaryRolloutSections(job: JobQueueRecord, instanceId: number): readonly ArrSyncSection[] {
  const rollout = canaryRolloutQueries.getById(Number(job.payload.rolloutId));
  if (!rollout || rollout.status !== 'rolling_out') return [];
  const batch = rollout.remainingTargets.slice(rollout.batchCursor, rollout.batchCursor + rollout.maxBatchSize);
  if (!batch.some((target) => target.instanceId === instanceId)) return [];
  const sections = (rollout.sections ?? []).filter(isArrSyncSection);
  return sections.length > 0 ? sections : ARR_SYNC_SECTIONS;
}

/**
 * Sections a running `drift.remediate` job covers on this instance: exactly the `sections` recorded
 * on its payload at enqueue (the handler never remediates outside them). A job queued before the
 * payload carried `sections` falls back to the policy's allowed sections, the handler's upper bound.
 */
function resolveDriftRemediateSections(
  job: JobQueueRecord,
  instance: { id: number; type: string }
): readonly ArrSyncSection[] {
  if (job.status !== 'running' || Number(job.payload.instanceId) !== instance.id) return [];
  const payload: Record<string, unknown> = job.payload;
  if (Array.isArray(payload.sections)) return payload.sections.filter(isArrSyncSection);
  if (!isSyncPreviewArrType(instance.type)) return [];
  return driftRemediationPolicyQueries.get(instance.id, instance.type).allowedSections.filter(isArrSyncSection);
}

/**
 * The section a running `arr.sync*` job is working on. The handler runs its sections in order and
 * claims each one (`in_progress`, published as a `sync.section` event) before syncing it, so the
 * current section is the claimed one or, before the next claim, the first section still `pending`.
 * Returns null when no section is in flight (nothing left to run).
 */
function currentArrSyncSection(
  sections: readonly ArrSyncSection[],
  persisted: SectionStatusMap
): ArrSyncSection | null {
  return (
    sections.find((section) => persisted[section] === 'in_progress') ??
    sections.find((section) => persisted[section] === 'pending') ??
    null
  );
}

/**
 * Reconciles persisted section sync status with the instance's active `arr.sync*` jobs, any
 * active canary rollout batch that includes the instance, and a running `drift.remediate` job.
 *
 * A job is marked `running` when the dispatcher claims it, but the section only flips to
 * `in_progress` later inside the handler, so a running job covering a `pending` section reports it
 * as `in_progress`. A running `arr.sync*` job reports only its current section that way; its other
 * `pending` sections stay queued until the handler reaches them. A `pending` section with no queued
 * or running job covering it (a skipped or cancelled run) reports `idle` instead of a stale queued
 * state.
 */
export function deriveSectionStatus(instanceId: number, persisted: SectionStatusMap): SectionStatusMap {
  const running = new Set<ArrSyncSection>();
  const queued = new Set<ArrSyncSection>();
  const cover = (job: JobQueueRecord, sections: readonly ArrSyncSection[]): void => {
    const target = job.status === 'running' ? running : queued;
    for (const section of sections) {
      target.add(section);
    }
  };
  for (const job of jobQueueQueries.listActiveByJobTypesAndInstanceId(ARR_SYNC_JOB_TYPES, instanceId)) {
    const sections = resolveJobSections(job);
    if (job.status !== 'running') {
      cover(job, sections);
      continue;
    }
    const current = currentArrSyncSection(sections, persisted);
    if (current) running.add(current);
    for (const section of sections) {
      if (section !== current) queued.add(section);
    }
  }
  const now = Date.now();
  for (const job of jobQueueQueries.listByJobTypes(['sync.canary.rollout'])) {
    if (job.status !== 'running' && !isDueQueuedJob(job, now)) continue;
    cover(job, resolveCanaryRolloutSections(job, instanceId));
  }
  const instance = arrInstancesQueries.getById(instanceId);
  if (instance) {
    for (const job of jobQueueQueries.listActiveByJobTypesAndInstanceId(['drift.remediate'], instanceId)) {
      cover(job, resolveDriftRemediateSections(job, instance));
    }
  }

  const derived = { ...persisted };
  for (const section of ARR_SYNC_SECTIONS) {
    const status = persisted[section];
    if (status !== 'pending' && status !== 'in_progress') continue;
    if (running.has(section)) {
      derived[section] = 'in_progress';
    } else if (status === 'pending' && !queued.has(section)) {
      derived[section] = 'idle';
    }
  }
  return derived;
}
