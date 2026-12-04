/**
 * Live refresh for per-instance scheduled-run pages (rename, upgrades): re-runs the page load when
 * a run of `jobType` finishes for the page's instance, so `lastRunAt`, the next-run countdown and run
 * history update without a reload.
 */
import { browser } from '$app/env';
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

/**
 * A subscription that follows the page's current instance: `follow(id)` (re)subscribes when the id
 * changes, `stop()` tears it down. A no-op during SSR.
 */
export function createInstanceRunsSubscription(key: string, jobType: JobType) {
  let instanceId: number | null = null;
  let unsubscribe: (() => void) | null = null;

  function stop(): void {
    unsubscribe?.();
    unsubscribe = null;
    instanceId = null;
  }

  function follow(nextId: number): void {
    if (!browser || nextId === instanceId) return;
    stop();
    instanceId = nextId;
    unsubscribe = subscribeInstanceRuns(key, jobType, nextId);
  }

  return { follow, stop };
}
