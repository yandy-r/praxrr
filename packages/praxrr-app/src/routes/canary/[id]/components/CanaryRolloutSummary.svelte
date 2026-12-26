<script lang="ts">
  import Badge from '#ui/badge/Badge.svelte';
  import { SYNC_HISTORY_STATUS_LABEL, syncHistoryStatusVariant } from '#ui/sync-history/syncHistoryStatus.ts';
  import type { CanaryRolloutDetail } from '#sync/canary/types.ts';
  import { ROLLOUT_STATUS_LABEL, ROLLOUT_STATUS_VARIANT } from '../canaryDetail.ts';
  import { formatDateTime } from '#lib/client/utils/format.ts';

  export let rollout: CanaryRolloutDetail;
  export let remainingCount: number;
</script>

<div class="flex flex-wrap items-start justify-between gap-3">
  <div class="flex flex-wrap items-center gap-3">
    <h1 class="text-2xl font-bold text-neutral-900 dark:text-neutral-50">
      {rollout.canaryInstanceName}
    </h1>
    <Badge variant={rollout.arrType}>{rollout.arrType}</Badge>
    <Badge variant={ROLLOUT_STATUS_VARIANT[rollout.status]}>{ROLLOUT_STATUS_LABEL[rollout.status]}</Badge>
    {#if rollout.canaryStatus}
      <Badge variant={syncHistoryStatusVariant(rollout.canaryStatus)}>
        Canary: {SYNC_HISTORY_STATUS_LABEL[rollout.canaryStatus]}
      </Badge>
    {/if}
  </div>
</div>

<dl class="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3 lg:grid-cols-4">
  <div>
    <dt class="text-xs tracking-wide text-neutral-500 uppercase dark:text-neutral-400">Started</dt>
    <dd class="text-neutral-900 dark:text-neutral-100">{formatDateTime(rollout.startedAt, '—')}</dd>
  </div>
  <div>
    <dt class="text-xs tracking-wide text-neutral-500 uppercase dark:text-neutral-400">Finished</dt>
    <dd class="text-neutral-900 dark:text-neutral-100">{formatDateTime(rollout.finishedAt, '—')}</dd>
  </div>
  <div>
    <dt class="text-xs tracking-wide text-neutral-500 uppercase dark:text-neutral-400">Batch size</dt>
    <dd class="text-neutral-900 dark:text-neutral-100">{rollout.maxBatchSize}</dd>
  </div>
  <div>
    <dt class="text-xs tracking-wide text-neutral-500 uppercase dark:text-neutral-400">Partial policy</dt>
    <dd class="text-neutral-900 dark:text-neutral-100">{rollout.partialPolicy}</dd>
  </div>
  <div>
    <dt class="text-xs tracking-wide text-neutral-500 uppercase dark:text-neutral-400">Remaining</dt>
    <dd class="text-neutral-900 dark:text-neutral-100">{remainingCount}</dd>
  </div>
  <div>
    <dt class="text-xs tracking-wide text-neutral-500 uppercase dark:text-neutral-400">Trigger</dt>
    <dd class="text-neutral-900 dark:text-neutral-100">{rollout.trigger}</dd>
  </div>
</dl>
