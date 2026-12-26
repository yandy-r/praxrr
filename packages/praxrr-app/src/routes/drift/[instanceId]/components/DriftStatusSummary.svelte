<script lang="ts">
  import Badge from '#ui/badge/Badge.svelte';
  import NarrationBlock from '#ui/narration/NarrationBlock.svelte';
  import {
    DRIFT_REMEDIATION_STATUS_LABEL,
    DRIFT_REMEDIATION_TRIGGER_LABEL,
    driftRemediationStatusVariant,
  } from '#ui/drift/driftStatus.ts';
  import { narrateDriftReason, narrateDriftCounts } from '#shared/narration/index.ts';
  import type { NarrationLevel } from '#shared/narration/index.ts';
  import type { DriftDetailResponse } from '#sync/drift/responses.ts';
  import { formatDateTime } from '#lib/client/utils/format.ts';

  export let detail: DriftDetailResponse;
  export let lastRemediation: DriftDetailResponse['lastRemediation'] | null;
  export let level: NarrationLevel;
  export let verbose: boolean;
</script>

<div class="flex flex-wrap items-center gap-4 text-xs text-neutral-500 dark:text-neutral-400">
  <span>Drifted {detail.counts.drifted}</span>
  <span>Missing {detail.counts.missing}</span>
  <span>Unmanaged {detail.counts.unmanaged}</span>
  <span>Pending removal {detail.counts.prune}</span>
  {#if detail.suppression.state !== 'none'}
    <span>Alerting {detail.suppression.effectiveDrifted + detail.suppression.effectiveMissing}</span>
  {/if}
  <span>Checked {formatDateTime(detail.checkedAt, 'Never')}</span>
  {#if detail.driftDetectedAt}
    <span>Drift detected {formatDateTime(detail.driftDetectedAt, 'Never')}</span>
  {/if}
</div>

{#if lastRemediation && lastRemediation.status}
  <div class="flex flex-wrap items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
    <span class="font-medium text-neutral-700 dark:text-neutral-300">
      Last {lastRemediation.trigger ? DRIFT_REMEDIATION_TRIGGER_LABEL[lastRemediation.trigger] : 'remediation'}:
    </span>
    <Badge variant={driftRemediationStatusVariant(lastRemediation.status)}>
      {DRIFT_REMEDIATION_STATUS_LABEL[lastRemediation.status]}
    </Badge>
    <span>{formatDateTime(lastRemediation.at, 'Never')}</span>
    {#if lastRemediation.syncHistoryId !== null}
      <a
        href={`/sync-history/${lastRemediation.syncHistoryId}`}
        class="text-accent-600 dark:text-accent-500 font-medium hover:underline"
      >
        Sync history #{lastRemediation.syncHistoryId} →
      </a>
    {/if}
  </div>
{/if}

<div class="space-y-2 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
  <div class="flex items-start justify-between gap-3">
    <NarrationBlock line={narrateDriftReason(detail.status, detail.reason, level)} {verbose} />
    <button
      type="button"
      class="text-accent-600 dark:text-accent-500 shrink-0 text-xs font-medium hover:underline"
      on:click={() => (verbose = !verbose)}
    >
      {verbose ? 'Hide details' : 'Show details'}
    </button>
  </div>
  {#if detail.counts.drifted > 0 || detail.counts.missing > 0 || detail.counts.unmanaged > 0 || detail.counts.prune > 0}
    <NarrationBlock line={narrateDriftCounts(detail.counts, detail.status, level)} {verbose} />
  {/if}
</div>
