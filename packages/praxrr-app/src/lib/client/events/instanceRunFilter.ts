/** Pure live-event filter for per-instance scheduled-run pages; kept free of `$app/*` so Deno tests can import it. */
import type { JobType } from '$jobs/queueTypes.ts';
import type { LiveEvent } from '$shared/events/types.ts';

/** Whether `e` is a finished run of `jobType` for exactly `instanceId`. */
export function isInstanceRunFinished(e: LiveEvent, jobType: JobType, instanceId: number): boolean {
  return e.type === 'job.finished' && e.jobType === jobType && e.instanceId === instanceId;
}
