<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { Loader2, RefreshCw, Wrench } from 'lucide-svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import {
    DRIFT_STATUS_LABEL,
    DRIFT_SUPPRESSION_LABEL,
    driftStatusVariant,
    driftSuppressionVariant,
  } from '#ui/drift/driftStatus.ts';
  import type { DriftDetailResponse } from '#sync/drift/responses.ts';

  export let detail: DriftDetailResponse | null;
  export let instanceId: number | null;
  export let canReconcile: boolean;
  export let reconciling: boolean;
  export let refreshing: boolean;
  export let loading: boolean;

  const dispatch = createEventDispatcher<{ reconcile: void; refresh: void }>();
</script>

<div class="flex flex-wrap items-start justify-between gap-3">
  <div class="flex flex-wrap items-center gap-3">
    <h1 class="text-2xl font-bold text-neutral-900 dark:text-neutral-50">
      {detail?.instanceName ?? `Instance ${instanceId}`}
    </h1>
    {#if detail}
      <Badge variant={detail.arrType}>{detail.arrType}</Badge>
      <Badge variant={driftStatusVariant(detail.status)}>{DRIFT_STATUS_LABEL[detail.status]}</Badge>
      {#if detail.suppression.state !== 'none'}
        <Badge variant={driftSuppressionVariant(detail.suppression.state)}>
          {DRIFT_SUPPRESSION_LABEL[detail.suppression.state]}
        </Badge>
      {/if}
      {#if detail.remediationPolicy.mode === 'auto'}
        <Badge variant="accent">Auto</Badge>
      {/if}
    {/if}
  </div>
  <div class="flex flex-wrap items-center gap-2">
    {#if canReconcile}
      <button
        type="button"
        class="flex items-center gap-2 rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-800 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-700 dark:text-neutral-100 dark:hover:bg-neutral-800"
        disabled={reconciling || refreshing}
        on:click={() => dispatch('reconcile')}
      >
        {#if reconciling}
          <Loader2 size={14} class="animate-spin" />
        {:else}
          <Wrench size={14} />
        {/if}
        Reconcile
      </button>
    {/if}
    <button
      type="button"
      class="bg-accent-600 hover:bg-accent-700 dark:bg-accent-500 dark:hover:bg-accent-600 flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-60"
      disabled={refreshing || (loading && !detail)}
      on:click={() => dispatch('refresh')}
    >
      <RefreshCw size={14} class={refreshing ? 'animate-spin' : ''} />
      Refresh now
    </button>
  </div>
</div>
