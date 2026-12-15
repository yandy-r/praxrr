import type { JobFailureCode, SafeJobEvidence } from '#shared/jobs/evidence.ts';
import type { TrashGuideSupportedArrType } from '#shared/trashguide/types.ts';

/**
 * Ordered inventory of every queued workflow Praxrr can dispatch.
 *
 * Runtime consumers (including the transparency audit) use this tuple so the
 * compile-time union and runtime inventory cannot drift apart.
 */
export const JOB_TYPES = [
  'arr.upgrade',
  'arr.rename',
  'arr.sync',
  'arr.sync.qualityProfiles',
  'arr.sync.delayProfiles',
  'arr.sync.mediaManagement',
  'arr.sync.metadataProfiles',
  'arr.pull.startup',
  'pcd.sync',
  'trashguide.sync',
  'backup.create',
  'backup.cleanup',
  'logs.cleanup',
  'drift.check',
  'drift.remediate',
  'sync.history.cleanup',
  'sync.canary.rollout',
  'config-health.snapshot',
  'config-health.cleanup',
  'history.cleanup',
  'db.maintenance',
] as const;

export type JobType = (typeof JOB_TYPES)[number];

export type JobStatus = 'queued' | 'running' | 'success' | 'failed' | 'cancelled';

export type JobSource = 'schedule' | 'manual' | 'system';

export type JobRunStatus = 'success' | 'failure' | 'skipped' | 'cancelled';

export type ArrSyncSection = 'qualityProfiles' | 'delayProfiles' | 'mediaManagement' | 'metadataProfiles';

interface ArrSyncJobPayload {
  instanceId: number;
  sections?: ArrSyncSection[];
  section?: ArrSyncSection;
  /** Correlates the run's confirmed outcomes back to the reviewed sync preview. */
  previewId?: string;
}

interface ArrSyncSectionJobPayload {
  instanceId: number;
}

interface ArrRenameJobPayload {
  instanceId: number;
}

interface ArrUpgradeJobPayload {
  instanceId: number;
}

interface PcdSyncJobPayload {
  databaseId: number;
}

export interface TrashGuideSyncJobPayload {
  sourceId: number;
  trigger: 'manual' | 'scheduled';
  requestedAt?: string;
  /**
   * Correlation token minted at enqueue and preserved across dedupe-coalesced triggers.
   * Exists during queued/running (in the queue payload) before any run-history row is created, so a
   * manual initiating surface can link to its run by id rather than by timestamp matching. It
   * correlates the initiating request(s) to their run; because a scheduled auto-reschedule reuses the
   * same slot payload, consecutive scheduled runs of one source may carry the same token — the durable
   * per-run identity therefore remains `job_run_history.id`, which the token narrows to but never replaces.
   */
  runToken?: string;
  /** Durable source-identity snapshot so a since-deleted/disabled source stays identifiable. */
  sourceName?: string;
  sourceArrType?: TrashGuideSupportedArrType;
}

/** Closed, safe vocabulary of manual/scheduled TRaSH sync failure reasons. */
export type TrashGuideSyncFailureCode =
  'source_missing' | 'source_disabled' | 'network' | 'parser_failed' | 'sync_failed' | 'internal';

/**
 * Typed, closed, SAFE failure evidence for a TRaSH sync run.
 *
 * `message`/`recoveryAction` are pre-authored safe copy — they never contain raw exception text,
 * git/parser diagnostics, credentials, or hostnames. Mirrors `SyncPreviewFailureReason`.
 */
export interface TrashGuideSyncFailureReason {
  readonly code: TrashGuideSyncFailureCode;
  readonly message: string;
  readonly recoveryAction: string;
}

/** Fetched/applied counts carried in terminal TRaSH sync evidence. */
export interface TrashGuideSyncCounts {
  commitsBehind: number;
  parsedFiles: number;
  failedFiles: number;
  activeOperations: number;
  removedEntities: number;
  renamedEntities: number;
}

/**
 * Versioned, structured terminal evidence for one TRaSH sync run, serialized into
 * `job_run_history.output`. `job_run_history` has no FK to the source, so this snapshot survives a
 * source hard-delete. `status` reuses `JobRunStatus` to avoid a second spelling of terminal state.
 */
export interface TrashGuideSyncRunEvidence {
  schemaVersion: 1;
  runToken: string | null;
  source: {
    id: number;
    name: string | null;
    arrType: TrashGuideSupportedArrType | null;
  };
  trigger: 'manual' | 'scheduled';
  requestedAt: string | null;
  status: JobRunStatus;
  counts: TrashGuideSyncCounts | null;
  failure: TrashGuideSyncFailureReason | null;
  retry: { rescheduleAt: string | null; retryable: boolean };
}

/**
 * The single wire view of a source's current queue slot + latest terminal run, built once by
 * `getTrashGuideSyncStatus` and reused by the POST response and the GET status resolver.
 */
export interface TrashGuideSyncStatusView {
  sourceId: number;
  sourceName: string | null;
  arrType: TrashGuideSupportedArrType | null;
  queueId: number | null;
  current: {
    status: JobStatus;
    runAt: string;
    startedAt: string | null;
    attempts: number;
    runToken: string | null;
  } | null;
  latestRun: {
    id: number;
    status: JobRunStatus;
    startedAt: string;
    finishedAt: string;
    durationMs: number;
    evidence: TrashGuideSyncRunEvidence | null;
  } | null;
}

interface ArrPullStartupJobPayload {
  enqueuedAt?: string;
}

type ArrSyncCleanupOnlyPayload = Record<string, never>;

/** Payload for a backup.create slot: scheduled runs retain their schedule; manual runs omit it. */
interface BackupCreateJobPayload {
  schedule?: string;
}

/**
 * Payload for the global drift.check sweep. Empty `{}` starts a fresh sweep; the
 * continuation carries a cursor so a chunked sweep can resume without monopolizing the
 * single-flag serialized dispatcher.
 */
interface DriftCheckJobPayload {
  sweepStartedAt?: string;
  cursor?: number;
}

/**
 * Payload for one opt-in drift auto-remediation attempt. `driftSignature` pins the drift
 * event the job was queued for; the handler cancels when the stored signature has moved on.
 * `sections` records the exact sections the attempt targets: the handler never remediates a
 * section outside it, and the sync page marks only these sections in progress. It is optional
 * only so jobs queued before it existed still run (they fall back to the handler's decision).
 */
interface DriftRemediateJobPayload {
  instanceId: number;
  driftSignature: string;
  sections?: ArrSyncSection[];
}

interface CanaryRolloutJobPayload {
  rolloutId: number;
}

export interface JobPayloadByType {
  'arr.sync': ArrSyncJobPayload;
  'arr.sync.qualityProfiles': ArrSyncSectionJobPayload;
  'arr.sync.delayProfiles': ArrSyncSectionJobPayload;
  'arr.sync.mediaManagement': ArrSyncSectionJobPayload;
  'arr.sync.metadataProfiles': ArrSyncSectionJobPayload;
  'arr.upgrade': ArrUpgradeJobPayload;
  'arr.rename': ArrRenameJobPayload;
  'pcd.sync': PcdSyncJobPayload;
  'trashguide.sync': TrashGuideSyncJobPayload;
  'arr.pull.startup': ArrPullStartupJobPayload;
  'backup.create': BackupCreateJobPayload;
  'backup.cleanup': ArrSyncCleanupOnlyPayload;
  'logs.cleanup': ArrSyncCleanupOnlyPayload;
  'drift.check': DriftCheckJobPayload;
  'drift.remediate': DriftRemediateJobPayload;
  'sync.history.cleanup': ArrSyncCleanupOnlyPayload;
  'sync.canary.rollout': CanaryRolloutJobPayload;
  'config-health.snapshot': ArrSyncCleanupOnlyPayload;
  'config-health.cleanup': ArrSyncCleanupOnlyPayload;
  'history.cleanup': ArrSyncCleanupOnlyPayload;
  'db.maintenance': ArrSyncCleanupOnlyPayload;
}

export type JobPayload<T extends JobType = JobType> = T extends JobType ? JobPayloadByType[T] : never;

export type AnyJobPayload = JobPayloadByType[JobType];

export interface JobQueueRecord {
  id: number;
  jobType: JobType;
  status: JobStatus;
  runAt: string;
  payload: AnyJobPayload & Record<string, unknown>;
  source: JobSource;
  dedupeKey: string | null;
  cooldownUntil: string | null;
  attempts: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ArrPullStartupCounters {
  imported: number;
  skippedDefault: number;
  skippedNoMatch: number;
  conflicted: number;
  failed: number;
}

// Keep run status aligned with JobRunStatus to avoid introducing a separate status model.
export interface ArrPullStartupInstanceResult extends ArrPullStartupCounters {
  instanceId: number;
  instanceName: string;
  status: JobRunStatus;
}

export interface ArrPullStartupRunResult extends ArrPullStartupCounters {
  runId: string;
  status: JobRunStatus;
  startedAt: string;
  finishedAt: string | null;
  instances: ArrPullStartupInstanceResult[];
}

export interface JobRunHistoryRecord {
  id: number;
  queueId: number | null;
  jobType: JobType;
  status: JobRunStatus;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  /** Safe, back-compat summary column (failure message for failed runs); prefer `evidence`. */
  error: string | null;
  /** Safe, back-compat summary column (output/decision preview); prefer `evidence`. */
  output: string | null;
  /**
   * Structured safe durable evidence. `null` for legacy rows written before
   * the evidence contract existed — such rows must never be shown as validated evidence.
   */
  evidence: SafeJobEvidence | null;
  createdAt: string;
}

/**
 * What a job handler returns to the dispatcher. Discriminated by `status` so a `failure`
 * is unrepresentable without a typed {@link JobFailureCode}. There is intentionally NO
 * free-form `error` channel — raw exception text goes to the sanitized logger only, and
 * the dispatcher derives the safe durable {@link SafeJobEvidence} from this result via
 * `buildSafeJobEvidence`.
 */
export type JobHandlerResult =
  | {
      status: 'success' | 'skipped' | 'cancelled';
      /** Safe count/summary of what ran; bounded before persistence. */
      output?: string;
      /** Human-readable subject name; falls back to the per-JobType descriptor when omitted. */
      target?: string | null;
      /** Short safe decision/skip/cancel summary; bounded before persistence. */
      decision?: string;
      rescheduleAt?: string | null;
      /**
       * Replaces the queue row payload when the job is rescheduled. Used when the next run is a
       * different kind than the one that just finished (e.g. a manual run handing the slot back
       * to the recurring scheduled run).
       */
      reschedulePayload?: Record<string, unknown>;
      /**
       * Overrides the queue row `source` on reschedule. Omit to keep the row's existing source;
       * set `'schedule'` when handing a manual run's slot back to the recurring schedule.
       */
      rescheduleSource?: JobSource;
    }
  | {
      status: 'failure';
      /** Typed, closed failure reason; drives the pre-authored safe message + recovery copy. */
      failureCode: JobFailureCode;
      output?: string;
      target?: string | null;
      decision?: string;
      /** Optional static recovery override; omit to use the code's pre-authored default. */
      recovery?: string;
      rescheduleAt?: string | null;
      /** Replaces the queue row payload on reschedule; see the success/skip variant. */
      reschedulePayload?: Record<string, unknown>;
      /** Overrides the queue row `source` on reschedule; see the success/skip variant. */
      rescheduleSource?: JobSource;
      /**
       * Marks `rescheduleAt` as a bounded retry of this same run: the queue row keeps its
       * `attempts` count. Any other reschedule starts a new run and resets `attempts` to 0.
       */
      retry?: boolean;
    };

export type JobHandler = (job: JobQueueRecord) => Promise<JobHandlerResult>;
