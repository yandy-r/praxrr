<script lang="ts">
  import { RefreshCw } from 'lucide-svelte';
  import type { TrendFilterSelection } from './TrendFilters.svelte';
  import HealthTrendChart from './HealthTrendChart.svelte';
  import HealthTrendTable from './HealthTrendTable.svelte';
  import {
    TREND_TIME_ZONE,
    appliedRangeText,
    engineContextText,
    retentionText,
    type ConfigHealthTrendsResponse,
  } from '../detailHelpers.ts';

  export let trendResult: ConfigHealthTrendsResponse;
  export let trendLoading: boolean;
  export let appliedTrendFilter: TrendFilterSelection;
  export let jsonExportHref: string | null;
  export let csvExportHref: string | null;
  export let refreshTrends: () => void;
  export let showAllRetained: () => void;

  function evidenceStateText(result: ConfigHealthTrendsResponse): string {
    if (result.points.length === 0) {
      return appliedTrendFilter.range === 'all'
        ? 'No Config Health snapshots have been collected or remain retained for this instance.'
        : 'No snapshots match the applied range. Try a wider range or All retained.';
    }
    if (result.points.length === 1)
      return 'One persisted point is available; it does not establish a direction of change.';
    if (result.counts.measured === 0) {
      return `All ${result.counts.points} points are explicit unknown, missing, or not-recorded evidence gaps.`;
    }
    const gaps = result.counts.unknown + result.counts.missing;
    return gaps > 0
      ? `${result.counts.measured} measured point${result.counts.measured === 1 ? '' : 's'} and ${gaps} explicit evidence gap${gaps === 1 ? '' : 's'}.`
      : `${result.counts.measured} measured points with no missing or unknown evidence in this selection.`;
  }
</script>

<div class="space-y-4" aria-busy={trendLoading}>
  <div
    class="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"
  >
    <div class="min-w-0 space-y-1">
      <h2 class="text-base font-semibold text-neutral-900 dark:text-neutral-100">Applied historical evidence</h2>
      <p class="text-sm break-words text-neutral-600 dark:text-neutral-300">
        {appliedRangeText(trendResult, appliedTrendFilter)} · {trendResult.normalizedFilter.profile === null
          ? 'Overall health'
          : `Exact profile: ${trendResult.normalizedFilter.profile}`}
      </p>
      <p class="text-xs text-neutral-500 dark:text-neutral-400">
        {trendResult.counts.points} point{trendResult.counts.points === 1 ? '' : 's'} · Times shown in
        {TREND_TIME_ZONE}
      </p>
    </div>
    <div class="flex flex-wrap gap-2">
      <button
        type="button"
        class="flex items-center gap-2 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
        on:click={refreshTrends}
      >
        <RefreshCw size={14} class={trendLoading ? 'animate-spin' : ''} />
        Refresh history
      </button>
      {#if jsonExportHref && csvExportHref}
        <a
          href={jsonExportHref}
          class="bg-accent-600 hover:bg-accent-700 dark:bg-accent-500 dark:hover:bg-accent-600 rounded-lg px-3 py-2 text-sm font-medium text-white"
        >
          Export JSON
        </a>
        <a
          href={csvExportHref}
          class="rounded-lg border border-neutral-300 px-3 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          Export CSV
        </a>
      {/if}
    </div>
  </div>

  <div
    class="rounded-lg border border-neutral-300 bg-neutral-50 p-3 text-sm text-neutral-700 dark:border-neutral-700 dark:bg-neutral-900/60 dark:text-neutral-200"
  >
    <p>{evidenceStateText(trendResult)}</p>
    {#if trendResult.points.length === 0 && appliedTrendFilter.range !== 'all'}
      <button
        type="button"
        class="text-accent-600 dark:text-accent-400 mt-2 font-medium hover:underline"
        on:click={showAllRetained}
      >
        Show all retained history
      </button>
    {/if}
  </div>

  <div class="grid gap-3 lg:grid-cols-2">
    <div
      class="rounded-lg border border-neutral-200 p-3 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-300"
    >
      <h3 class="font-semibold text-neutral-900 dark:text-neutral-100">Retention context</h3>
      <p class="mt-1">{retentionText(trendResult)}</p>
    </div>
    <div
      class="rounded-lg border border-neutral-200 p-3 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-300"
    >
      <h3 class="font-semibold text-neutral-900 dark:text-neutral-100">Engine context</h3>
      <p class="mt-1">{engineContextText(trendResult)}</p>
    </div>
  </div>

  <HealthTrendChart result={trendResult} />
  <HealthTrendTable result={trendResult} timeZone={TREND_TIME_ZONE} />
</div>
