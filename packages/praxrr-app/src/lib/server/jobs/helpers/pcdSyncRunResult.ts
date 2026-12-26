/**
 * Looks up the safe outcome of one finished `pcd.sync` run so the Changes page can show why a
 * queued pull failed. Only the pre-authored evidence copy is returned; raw error text
 * never leaves the server.
 */
import { jobRunHistoryQueries } from '#db/queries/jobRunHistory.ts';
import type { JobRunHistoryRecord, JobRunStatus } from '#jobs/queueTypes.ts';
import { parsePositiveInteger } from '#http/params.ts';

export interface PcdSyncRunResult {
  status: JobRunStatus;
  /** Safe failure copy for a failed run; null otherwise. */
  error: string | null;
  /** Safe recovery hint for a failed run; null otherwise. */
  recovery: string | null;
}

type RunLookup = (runId: number) => JobRunHistoryRecord | undefined;

/**
 * Returns the run's status and safe failure copy, or null when the ids are invalid or the run does
 * not belong to the given `pcd.sync` queue job.
 */
export function getPcdSyncRunResult(
  jobIdInput: unknown,
  runIdInput: unknown,
  getRun: RunLookup = (runId) => jobRunHistoryQueries.getById(runId)
): PcdSyncRunResult | null {
  if (typeof jobIdInput !== 'string' || typeof runIdInput !== 'string') return null;
  const jobIdResult = parsePositiveInteger(jobIdInput, 'job id');
  const runIdResult = parsePositiveInteger(runIdInput, 'run id');
  if ('error' in jobIdResult || 'error' in runIdResult) return null;
  const jobId = jobIdResult.value;
  const runId = runIdResult.value;

  const run = getRun(runId);
  if (!run || run.jobType !== 'pcd.sync' || run.queueId !== jobId) return null;

  const failed = run.status === 'failure';
  return {
    status: run.status,
    error: failed ? (run.evidence?.failure?.message ?? null) : null,
    recovery: failed ? (run.evidence?.recovery ?? null) : null,
  };
}
