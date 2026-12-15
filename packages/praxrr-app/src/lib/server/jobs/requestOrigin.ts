/**
 * Remembers which HTTP request queued a job, so the job's log lines carry that request's ID.
 * In-memory only: correlation is a logging aid and does not need to survive a restart.
 */

import { currentRequestId } from '#logger/requestContext.ts';
import type { JobQueueRecord } from './queueTypes.ts';

/** Later runs are schedules a request configured, not work it triggered. */
const TRIGGERED_WITHIN_MS = 60_000;
/** Bounds entries left behind by jobs that are cancelled before they run. */
const MAX_TRACKED_JOBS = 1000;

const requestIdByJob = new Map<number, string>();

/** Tie a just-queued job to the current request; clears a stale tie when there is none. */
export function rememberJobRequest(job: Pick<JobQueueRecord, 'id' | 'runAt' | 'status'>): void {
  // An upsert onto a running job changes nothing: that run belongs to whoever queued it.
  if (job.status === 'running') return;

  requestIdByJob.delete(job.id);
  const requestId = currentRequestId();
  if (!requestId || new Date(job.runAt).getTime() - Date.now() > TRIGGERED_WITHIN_MS) return;

  if (requestIdByJob.size >= MAX_TRACKED_JOBS) {
    const oldest = requestIdByJob.keys().next().value;
    if (oldest !== undefined) requestIdByJob.delete(oldest);
  }
  requestIdByJob.set(job.id, requestId);
}

/** Claim the request ID for a job about to run. One run only: recurring runs are not correlated. */
export function takeJobRequestId(jobId: number): string | undefined {
  const requestId = requestIdByJob.get(jobId);
  requestIdByJob.delete(jobId);
  return requestId;
}
