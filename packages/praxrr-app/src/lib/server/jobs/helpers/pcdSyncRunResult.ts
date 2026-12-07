/**
 * Looks up the safe outcome of one finished `pcd.sync` run so the Changes page can show why a
 * queued pull failed (YAN-1688). Only the pre-authored evidence copy is returned; raw error text
 * never leaves the server.
 */
import { jobRunHistoryQueries } from '#db/queries/jobRunHistory.ts';
import type { JobRunHistoryRecord, JobRunStatus } from '#jobs/queueTypes.ts';

export interface PcdSyncRunResult {
  status: JobRunStatus;
  /** Safe failure copy for a failed run; null otherwise. */
  error: string | null;
  /** Safe recovery hint for a failed run; null otherwise. */
  recovery: string | null;
}

type RunLookup = (runId: number) => JobRunHistoryRecord | undefined;

function parsePositiveInt(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Returns the run's status and safe failure copy, or null when the ids are invalid or the run does
 * not belong to the given `pcd.sync` queue job.
 */
export function getPcdSyncRunResult(
  jobIdInput: unknown,
  runIdInput: unknown,
  getRun: RunLookup = (runId) => jobRunHistoryQueries.getById(runId)
): PcdSyncRunResult | null {
  const jobId = parsePositiveInt(jobIdInput);
  const runId = parsePositiveInt(runIdInput);
  if (jobId === null || runId === null) return null;

  const run = getRun(runId);
  if (!run || run.jobType !== 'pcd.sync' || run.queueId !== jobId) return null;

  const failed = run.status === 'failure';
  return {
    status: run.status,
    error: failed ? (run.evidence?.failure?.message ?? null) : null,
    recovery: failed ? (run.evidence?.recovery ?? null) : null,
  };
}
