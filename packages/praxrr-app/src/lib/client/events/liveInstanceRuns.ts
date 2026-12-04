/**
 * Live refresh for per-instance scheduled-run pages (rename, upgrades): re-runs the page load when
 * a run of `jobType` finishes for the page's instance, so `lastRunAt`, the next-run countdown and run
 * history update without a reload.
 */
import { isInstanceRunFinished } from '$lib/client/events/instanceRunFilter.ts';
import { subscribeLive } from '$lib/client/events/liveInvalidate.ts';
import type { JobType } from '$jobs/queueTypes.ts';

export function subscribeInstanceRuns(key: string, jobType: JobType, instanceId: number): () => void {
  return subscribeLive({
    key,
    types: ['job.finished'],
    filter: (e) => isInstanceRunFinished(e, jobType, instanceId),
  });
}
