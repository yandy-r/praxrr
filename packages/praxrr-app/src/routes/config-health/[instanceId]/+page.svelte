<script lang="ts">
  import { afterNavigate } from '$app/navigation';
  import { onDestroy } from 'svelte';
  import { RefreshCw } from 'lucide-svelte';
  import { alertStore } from '#alerts/store.ts';
  import Badge from '#ui/badge/Badge.svelte';
  import { HEALTH_BAND_LABEL, bandVariant } from '#ui/health/healthStatus.ts';
  import type { ConfigHealthDetailResponse } from '#server/health/responses.ts';
  import TrendFilters, { type TrendFilterSelection } from './components/TrendFilters.svelte';
  import HealthDetailSummary from './components/HealthDetailSummary.svelte';
  import TrendEvidencePanel from './components/TrendEvidencePanel.svelte';
  import {
    DEFAULT_TREND_FILTER,
    trendRequestUrl,
    type ConfigHealthTrendsResponse,
    type ErrorResponse,
  } from './detailHelpers.ts';
  import type { PageData } from './$types';

  export let data: PageData;

  function exportUrl(result: ConfigHealthTrendsResponse, format: 'json' | 'csv'): string | null {
    if (data.instanceId === null || result.instance.id !== data.instanceId) return null;
    const params = new URLSearchParams({ format });
    if (result.normalizedFilter.from !== null) params.set('from', result.normalizedFilter.from);
    params.set('to', result.normalizedFilter.to);
    if (result.normalizedFilter.profile !== null) params.set('profile', result.normalizedFilter.profile);
    return `/api/v1/config-health/${result.instance.id}/trends/export?${params.toString()}`;
  }

  let detail: ConfigHealthDetailResponse | null = null;
  let detailLoading = false;
  let recomputing = false;
  let detailError: string | null = null;
  let detailRequestId = 0;
  let detailAbortController: AbortController | null = null;
  let verbose = false;

  let trendResult: ConfigHealthTrendsResponse | null = null;
  let trendLoading = false;
  let trendError: string | null = null;
  let trendStatus = 'Trend history has not loaded yet.';
  let trendRequestId = 0;
  let trendAbortController: AbortController | null = null;
  let appliedTrendFilter: TrendFilterSelection = DEFAULT_TREND_FILTER;
  let failedTrendFilter: TrendFilterSelection | null = null;
  let activeInstanceId: number | null | undefined;

  async function loadTrends(filter: TrendFilterSelection): Promise<void> {
    if (data.instanceId === null) return;
    const instanceId = data.instanceId;
    const requestId = ++trendRequestId;
    trendAbortController?.abort();
    const controller = new AbortController();
    trendAbortController = controller;
    trendLoading = true;
    trendError = null;
    trendStatus = trendResult
      ? 'Updating trend history. The previous successful result remains visible.'
      : 'Loading trend history.';

    try {
      const response = await fetch(trendRequestUrl(instanceId, filter), { signal: controller.signal });
      if (requestId !== trendRequestId) return;
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as ErrorResponse | null;
        if (requestId !== trendRequestId) return;
        throw new Error(body?.error ?? `Failed to load trend history (HTTP ${response.status})`);
      }

      const nextResult = (await response.json()) as ConfigHealthTrendsResponse;
      if (requestId !== trendRequestId) return;
      trendResult = nextResult;
      appliedTrendFilter = { ...filter };
      failedTrendFilter = null;
      trendStatus = `Trend history updated: ${nextResult.counts.points} persisted snapshot${nextResult.counts.points === 1 ? '' : 's'}.`;
    } catch (error) {
      if (controller.signal.aborted || requestId !== trendRequestId) return;
      trendError = error instanceof Error ? error.message : 'Failed to load trend history';
      failedTrendFilter = { ...filter };
      trendStatus = trendResult
        ? 'Trend update failed. The previous successful result remains visible.'
        : 'Trend history failed to load.';
    } finally {
      if (requestId === trendRequestId) {
        trendLoading = false;
        if (trendAbortController === controller) trendAbortController = null;
      }
    }
  }

  async function loadDetail(): Promise<void> {
    if (data.instanceId === null) return;
    const instanceId = data.instanceId;
    const requestId = ++detailRequestId;
    detailAbortController?.abort();
    const controller = new AbortController();
    detailAbortController = controller;
    detailLoading = true;
    detailError = null;

    try {
      const response = await fetch(`/api/v1/config-health/${instanceId}`, { signal: controller.signal });
      if (requestId !== detailRequestId) return;

      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as ErrorResponse | null;
        if (requestId !== detailRequestId) return;
        detailError = body?.error ?? `Failed to load config health (HTTP ${response.status})`;
        return;
      }

      const nextDetail = (await response.json()) as ConfigHealthDetailResponse;
      if (requestId !== detailRequestId) return;
      detail = nextDetail;
    } catch (err) {
      if (controller.signal.aborted || requestId !== detailRequestId) return;
      detailError = err instanceof Error ? err.message : 'Failed to load config health';
    } finally {
      if (requestId === detailRequestId) {
        detailLoading = false;
        if (detailAbortController === controller) detailAbortController = null;
      }
    }
  }

  /**
   * On-demand recompute: POST to persist a fresh snapshot, then adopt the returned detail and reload
   * the applied trend selection so eligible history gains the new point. Distinct from Refresh (a free,
   * unthrottled GET re-read that persists nothing). Rate-limited (429) and in-flight-bounded (409) per
   * instance; scoring does no live Arr I/O, so a degraded instance still returns 200 (`unknown` band).
   */
  async function recompute() {
    if (data.instanceId === null || recomputing) return;
    const instanceId = data.instanceId;
    // Supersede an in-flight detail GET so it cannot clobber the persisted recompute response.
    const requestId = ++detailRequestId;
    detailLoading = false;
    recomputing = true;

    try {
      const response = await fetch(`/api/v1/config-health/${instanceId}/recompute`, { method: 'POST' });
      if (requestId !== detailRequestId) return;

      if (response.status === 429) {
        alertStore.add('warning', 'Too many recompute requests for this instance — try again shortly.');
        return;
      }
      if (response.status === 409) {
        alertStore.add('info', 'A config health recompute for this instance is already in progress.');
        return;
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as ErrorResponse | null;
        alertStore.add('error', body?.error ?? `Failed to recompute config health (HTTP ${response.status})`);
        return;
      }

      const nextDetail = (await response.json()) as ConfigHealthDetailResponse;
      if (requestId !== detailRequestId) return;
      detail = nextDetail;
      detailError = null;
      void loadTrends(appliedTrendFilter);
      alertStore.add('success', `Health recomputed and saved — status: ${HEALTH_BAND_LABEL[nextDetail.overall.band]}.`);
    } catch (err) {
      if (requestId !== detailRequestId) return;
      alertStore.add('error', err instanceof Error ? err.message : 'Failed to recompute config health');
    } finally {
      if (requestId === detailRequestId) recomputing = false;
    }
  }

  function applyTrendFilters(filter: TrendFilterSelection): void {
    void loadTrends(filter);
  }

  function retryTrends(): void {
    void loadTrends(failedTrendFilter ?? appliedTrendFilter);
  }

  function refreshTrends(): void {
    void loadTrends(appliedTrendFilter);
  }

  function showAllRetained(): void {
    void loadTrends({
      range: 'all',
      days: null,
      from: null,
      to: null,
      profile: appliedTrendFilter.profile,
    });
  }

  $: jsonExportHref = trendResult ? exportUrl(trendResult, 'json') : null;
  $: csvExportHref = trendResult ? exportUrl(trendResult, 'csv') : null;

  function invalidateInstanceRequests(): void {
    detailRequestId += 1;
    detailAbortController?.abort();
    detailAbortController = null;
    trendRequestId += 1;
    trendAbortController?.abort();
    trendAbortController = null;
  }

  function loadInstance(instanceId: number | null): void {
    invalidateInstanceRequests();
    detail = null;
    detailLoading = false;
    recomputing = false;
    detailError = null;
    verbose = false;
    trendResult = null;
    trendLoading = false;
    trendError = null;
    trendStatus = 'Trend history has not loaded yet.';
    appliedTrendFilter = { ...DEFAULT_TREND_FILTER };
    failedTrendFilter = null;

    if (instanceId === null) return;
    void loadDetail();
    void loadTrends(appliedTrendFilter);
  }

  afterNavigate(() => {
    if (data.instanceId === activeInstanceId) return;
    activeInstanceId = data.instanceId;
    loadInstance(data.instanceId);
  });

  onDestroy(() => {
    invalidateInstanceRequests();
  });
</script>

<svelte:head>
  <title>{detail?.instanceName ?? `Instance ${data.instanceId}`} - Config Health Detail - Praxrr</title>
</svelte:head>

<div class="space-y-6">
  <div>
    <a href="/config-health" class="text-accent-600 dark:text-accent-500 text-sm font-medium hover:underline">
      ← Back to config health
    </a>
  </div>

  {#if data.instanceId === null || data.error}
    <div
      class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-900/20 dark:text-amber-200"
    >
      {data.error ?? 'Invalid instance ID'}
    </div>
  {:else}
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex flex-wrap items-center gap-3">
        <h1 class="text-2xl font-bold text-neutral-900 dark:text-neutral-50">
          {detail?.instanceName ?? `Instance ${data.instanceId}`}
        </h1>
        {#if detail}
          <Badge variant={detail.arrType}>{detail.arrType}</Badge>
          <Badge variant={bandVariant(detail.overall.band)}>{HEALTH_BAND_LABEL[detail.overall.band]}</Badge>
        {/if}
      </div>
      <div class="flex items-center gap-2">
        <button
          type="button"
          title="Re-read the current computed health (does not save a trend snapshot)"
          class="flex items-center gap-2 rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
          disabled={detailLoading || recomputing}
          on:click={loadDetail}
        >
          <RefreshCw size={14} class={detailLoading ? 'animate-spin' : ''} />
          Refresh
        </button>
        <button
          type="button"
          title="Recompute from stored drift and configuration and save a trend snapshot"
          class="bg-accent-600 hover:bg-accent-700 dark:bg-accent-500 dark:hover:bg-accent-600 flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-60"
          disabled={recomputing || (detailLoading && !detail)}
          on:click={recompute}
        >
          <RefreshCw size={14} class={recomputing ? 'animate-spin' : ''} />
          Recompute
        </button>
      </div>
    </div>

    {#if detailError}
      <div
        class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-900/20 dark:text-red-200"
      >
        <span>{detailError}</span>
        <button
          type="button"
          class="rounded-lg border border-red-400 px-3 py-1 text-xs font-medium text-red-900 hover:bg-red-100 dark:border-red-700 dark:text-red-200 dark:hover:bg-red-900/40"
          on:click={loadDetail}
        >
          Retry current health
        </button>
      </div>
    {/if}

    {#if detailLoading && !detail}
      <div
        class="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400"
      >
        Loading config health…
      </div>
    {/if}

    {#if detail}
      <HealthDetailSummary {detail} bind:verbose />
    {/if}

    <section
      class="space-y-4 border-t border-neutral-200 pt-6 dark:border-neutral-800"
      aria-label="Config Health history"
    >
      <TrendFilters
        instances={data.instances}
        instanceId={data.instanceId}
        availableProfiles={trendResult?.availableProfiles ?? []}
        appliedFilter={appliedTrendFilter}
        onapply={applyTrendFilters}
      />

      <p class="text-sm text-neutral-600 dark:text-neutral-300" role="status" aria-live="polite">
        {trendStatus}
      </p>

      {#if trendError}
        <div
          class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-900/20 dark:text-red-200"
        >
          <div>
            <p class="font-medium">Trend history could not be updated.</p>
            <p class="mt-1">{trendError}</p>
            {#if trendResult}
              <p class="mt-1 text-xs">The previous successful result remains below with its original applied labels.</p>
            {/if}
          </div>
          <button
            type="button"
            class="rounded-lg border border-red-400 px-3 py-2 text-sm font-medium text-red-900 hover:bg-red-100 dark:border-red-700 dark:text-red-200 dark:hover:bg-red-900/40"
            on:click={retryTrends}
          >
            Retry trend request
          </button>
        </div>
      {/if}

      {#if trendLoading && !trendResult}
        <div
          class="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400"
          aria-busy="true"
        >
          Loading persisted trend evidence…
        </div>
      {/if}

      {#if trendResult}
        <TrendEvidencePanel
          {trendResult}
          {trendLoading}
          {appliedTrendFilter}
          {jsonExportHref}
          {csvExportHref}
          {refreshTrends}
          {showAllRetained}
        />
      {/if}
    </section>
  {/if}
</div>
