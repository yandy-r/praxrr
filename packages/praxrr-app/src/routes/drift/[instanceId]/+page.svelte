<script lang="ts">
  import { onMount } from 'svelte';
  import { get } from 'svelte/store';
  import { invalidateAll } from '$app/navigation';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import { rememberSyncPreviewRequest } from '../../arr/[id]/sync/components/SyncPreviewTrigger.svelte';
  import { DRIFT_REMEDIATION_MODE_LABEL } from '#ui/drift/driftStatus.ts';
  import { alertStore } from '#alerts/store.ts';
  import { eventsStore } from '#stores/events.ts';
  import { clear, current, initEdit, isDirty, resetFromServer } from '#stores/dirty.ts';
  import { supportsFeature } from '#shared/arr/capabilities.ts';
  import type { NarrationLevel } from '#shared/narration/index.ts';
  import type { DriftDetailResponse } from '#sync/drift/responses.ts';
  import type { DriftRemediationMode, DriftRemediationPolicy } from '#sync/drift/types.ts';
  import type { SyncPreviewSection } from '#sync/preview/types.ts';
  import type { PageData } from './$types';
  import {
    DAY_MS,
    IDLE_PREVIEW,
    POLICY_SECTIONS,
    isPreviewResult,
    readError,
    type SuppressionInput,
    type SyncPreviewRouteState,
  } from './driftDetailPage.ts';
  import DriftAutoConfirmModal from './components/DriftAutoConfirmModal.svelte';
  import DriftChangeSections from './components/DriftChangeSections.svelte';
  import DriftDetailHeader from './components/DriftDetailHeader.svelte';
  import DriftLoadState from './components/DriftLoadState.svelte';
  import DriftReconcilePreview from './components/DriftReconcilePreview.svelte';
  import DriftRemediationPolicyForm from './components/DriftRemediationPolicyForm.svelte';
  import DriftStatusSummary from './components/DriftStatusSummary.svelte';
  import DriftSuppressionBar from './components/DriftSuppressionBar.svelte';

  export let data: PageData;

  let detail: DriftDetailResponse | null = null;
  let loading = false;
  let loadError: string | null = null;
  let refreshing = false;
  let detailRequestId = 0;
  let verbose = false;
  $: level = (verbose ? 'verbose' : 'summary') as NarrationLevel;

  // Reconcile → reviewed preview rendered by the shared SyncPreviewPanel.
  let previewState: SyncPreviewRouteState = IDLE_PREVIEW;
  let reconciling = false;

  // Suppression (acknowledge / snooze).
  let savingSuppression = false;

  // Remediation policy form (dirty-tracked).
  let serverPolicy: DriftRemediationPolicy | null = null;
  let policyHydrated = false;
  let savingPolicy = false;
  let showAutoConfirm = false;

  function hydratePolicy(policy: DriftRemediationPolicy) {
    serverPolicy = policy;
    const snapshot = { mode: policy.mode, allowedSections: [...policy.allowedSections] };
    if (!policyHydrated) {
      initEdit(snapshot);
      policyHydrated = true;
      return;
    }
    // A live reload must never clobber an in-progress edit.
    if (!savingPolicy && !get(isDirty)) resetFromServer(snapshot);
  }

  function setDetail(next: DriftDetailResponse) {
    detail = next;
    hydratePolicy(next.remediationPolicy);
  }

  async function loadDetail() {
    if (data.instanceId === null) return;
    const instanceId = data.instanceId;
    const requestId = ++detailRequestId;
    loading = true;
    loadError = null;

    try {
      const response = await fetch(`/api/v1/drift/${instanceId}`);
      if (requestId !== detailRequestId) return;

      if (!response.ok) {
        const message = await readError(response, 'Failed to load drift detail');
        if (requestId !== detailRequestId) return;
        loadError = message;
        return;
      }

      const next = (await response.json()) as DriftDetailResponse;
      if (requestId !== detailRequestId) return;
      setDetail(next);
    } catch (err) {
      if (requestId !== detailRequestId) return;
      loadError = err instanceof Error ? err.message : 'Failed to load drift detail';
    } finally {
      // loadDetail is the sole owner of `loading` (calls never overlap; refreshNow doesn't set
      // it), so clear it unconditionally — otherwise a refresh that bumps the guard mid-load
      // would strand the spinner forever.
      loading = false;
    }
  }

  /**
   * Run a fresh drift check. `afterApply` is the post-reconcile verification: a rate limit there
   * is informational (the apply already succeeded), and the result message reports whether the
   * instance is now in sync.
   */
  async function refreshNow(afterApply = false) {
    if (data.instanceId === null || refreshing) return;
    const instanceId = data.instanceId;
    // A fresh check supersedes any in-flight GET: bump the guard so a slow load can't
    // clobber the POST result assigned below.
    const requestId = ++detailRequestId;
    refreshing = true;

    try {
      const response = await fetch(`/api/v1/drift/${instanceId}`, { method: 'POST' });

      if (response.status === 429) {
        if (afterApply) {
          alertStore.add('info', 'Reconcile applied. The drift re-check is rate-limited; it will update shortly.');
        } else {
          alertStore.add('warning', 'Too many drift refreshes for this instance — try again shortly.');
        }
        return;
      }
      if (response.status === 409) {
        alertStore.add('info', 'A drift check for this instance is already in progress.');
        return;
      }
      if (!response.ok) {
        alertStore.add('error', await readError(response, 'Failed to refresh drift'));
        return;
      }

      const next = (await response.json()) as DriftDetailResponse;
      if (requestId !== detailRequestId) return;
      setDetail(next);
      if (!afterApply) {
        alertStore.add('success', 'Drift check complete.');
      } else if (next.status === 'in-sync') {
        alertStore.add('success', 'Reconcile verified — this instance is back in sync.');
      } else if (next.status === 'drifted') {
        alertStore.add('warning', 'Reconcile applied, but drift remains. Review the remaining changes.');
      } else {
        alertStore.add('warning', 'Reconcile applied, but the drift re-check could not confirm the instance state.');
      }
    } catch (err) {
      alertStore.add('error', err instanceof Error ? err.message : 'Failed to refresh drift');
    } finally {
      refreshing = false;
    }
  }

  async function reconcile() {
    if (data.instanceId === null || reconciling) return;
    const instanceId = data.instanceId;
    reconciling = true;
    previewState = { ...IDLE_PREVIEW, status: 'generating' };
    // Empty body ⇒ the server reconciles every currently drifted section. Regenerating re-sends
    // this same body so the new preview reflects the drift at that moment.
    const requestBody = '{}';

    try {
      const response = await fetch(`/api/v1/drift/${instanceId}/reconcile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
      });

      if (response.status === 409) {
        previewState = IDLE_PREVIEW;
        alertStore.add('warning', await readError(response, 'Drift changed; nothing to reconcile'));
        await loadDetail();
        return;
      }
      if (response.status === 429) {
        previewState = IDLE_PREVIEW;
        alertStore.add('warning', 'Preview capacity is busy — try reconciling again shortly.');
        return;
      }

      const payload = (await response.json().catch(() => null)) as unknown;
      if (!response.ok || !isPreviewResult(payload)) {
        // A hard generation failure returns the failed snapshot with a typed, safe `failure`;
        // 4xx validation errors keep the authored-safe `error` string. Never raw text.
        const record = (payload ?? {}) as {
          error?: unknown;
          failure?: { message?: unknown; recoveryAction?: unknown } | null;
        };
        const message =
          record.failure && typeof record.failure.message === 'string'
            ? record.failure.message
            : typeof record.error === 'string'
              ? record.error
              : 'Failed to create a reconcile preview.';
        const recoveryAction =
          record.failure && typeof record.failure.recoveryAction === 'string' ? record.failure.recoveryAction : null;
        previewState = { ...IDLE_PREVIEW, status: 'error', error: message, recoveryAction };
        alertStore.add('error', message);
        return;
      }

      rememberSyncPreviewRequest(payload.id, requestBody);
      previewState = {
        previewId: payload.id,
        status: 'ready',
        summary: payload.summary,
        error: null,
        recoveryAction: null,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create a reconcile preview.';
      previewState = { ...IDLE_PREVIEW, status: 'error', error: message };
      alertStore.add('error', message);
    } finally {
      reconciling = false;
    }
  }

  function dismissPreview() {
    previewState = IDLE_PREVIEW;
  }

  function handleApplied() {
    void refreshNow(true);
  }

  function currentSuppression(): SuppressionInput {
    const suppression = detail?.suppression;
    return {
      acknowledgeInstance: !!suppression && suppression.acknowledgedSignature !== null,
      acknowledgedEntityKeys: suppression ? [...suppression.acknowledgedEntityKeys] : [],
      snoozedUntil: suppression?.snoozedUntil ?? null,
    };
  }

  async function putSuppression(input: SuppressionInput, successMessage: string) {
    if (data.instanceId === null || !detail || savingSuppression) return;
    const instanceId = data.instanceId;
    const requestId = ++detailRequestId;
    savingSuppression = true;

    try {
      const response = await fetch(`/api/v1/drift/${instanceId}/suppression`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expectedSignature: detail.driftSignature, ...input }),
      });

      if (response.status === 409) {
        alertStore.add('warning', 'Drift changed since you reviewed it. Showing the latest drift — review and retry.');
        await loadDetail();
        return;
      }
      if (!response.ok) {
        alertStore.add('error', await readError(response, 'Failed to update drift suppression'));
        return;
      }

      const next = (await response.json()) as DriftDetailResponse;
      if (requestId === detailRequestId) setDetail(next);
      alertStore.add('success', successMessage);
      // Suppression changes drift attention; re-run layout load so the nav badge refreshes.
      await invalidateAll();
    } catch (err) {
      alertStore.add('error', err instanceof Error ? err.message : 'Failed to update drift suppression');
    } finally {
      savingSuppression = false;
    }
  }

  function acknowledgeAll() {
    void putSuppression({ ...currentSuppression(), acknowledgeInstance: true }, 'Drift acknowledged.');
  }

  function snooze(days: number) {
    const snoozedUntil = new Date(Date.now() + days * DAY_MS).toISOString();
    void putSuppression(
      { ...currentSuppression(), snoozedUntil },
      `Drift alerts snoozed for ${days} day${days === 1 ? '' : 's'}.`
    );
  }

  function clearSuppression() {
    void putSuppression(
      { acknowledgeInstance: false, acknowledgedEntityKeys: [], snoozedUntil: null },
      'Acknowledgement and snooze cleared.'
    );
  }

  function toggleEntityAck(key: string) {
    const base = currentSuppression();
    const acked = base.acknowledgedEntityKeys.includes(key);
    const acknowledgedEntityKeys = acked
      ? base.acknowledgedEntityKeys.filter((existing) => existing !== key)
      : [...base.acknowledgedEntityKeys, key];
    void putSuppression(
      { ...base, acknowledgedEntityKeys },
      acked ? 'Change acknowledgement removed.' : 'Change acknowledged.'
    );
  }

  function requestSavePolicy() {
    if (policyMode === 'auto' && serverPolicy?.mode !== 'auto') {
      showAutoConfirm = true;
      return;
    }
    void savePolicy();
  }

  async function savePolicy() {
    showAutoConfirm = false;
    if (data.instanceId === null || savingPolicy) return;
    const instanceId = data.instanceId;
    savingPolicy = true;

    try {
      const response = await fetch(`/api/v1/drift/${instanceId}/remediation-policy`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: policyMode, allowedSections: policySections }),
      });

      if (!response.ok) {
        alertStore.add('error', await readError(response, 'Failed to save remediation policy'));
        return;
      }

      const policy = (await response.json()) as DriftRemediationPolicy;
      serverPolicy = policy;
      resetFromServer({ mode: policy.mode, allowedSections: [...policy.allowedSections] });
      if (detail) detail = { ...detail, remediationPolicy: policy };
      alertStore.add('success', `Remediation policy saved (${DRIFT_REMEDIATION_MODE_LABEL[policy.mode]}).`);
    } catch (err) {
      alertStore.add('error', err instanceof Error ? err.message : 'Failed to save remediation policy');
    } finally {
      savingPolicy = false;
    }
  }

  $: policyMode = ($current.mode ?? 'off') as DriftRemediationMode;
  $: policySections = ($current.allowedSections ?? []) as SyncPreviewSection[];
  $: policyArrType = detail?.arrType ?? null;
  $: availablePolicySections = policyArrType
    ? POLICY_SECTIONS.filter((entry) => policyArrType !== null && supportsFeature(policyArrType, entry.surface)).map(
        (entry) => entry.section
      )
    : [];
  $: policyInvalid = policyMode === 'auto' && policySections.length === 0;

  $: suppression = detail?.suppression ?? null;
  $: instanceAcked = !!suppression && suppression.acknowledgedSignature !== null;
  $: ackedKeys = new Set(suppression?.acknowledgedEntityKeys ?? []);
  $: showSuppressionBar = !!detail && (detail.status === 'drifted' || suppression?.state !== 'none');
  $: canAcknowledge = detail?.status === 'drifted' && detail.driftSignature !== null;
  $: canReconcile = detail?.status === 'drifted' && detail.reconcilableSections.length > 0;
  $: reconcileSections = detail?.reconcilableSections ?? [];
  $: reconcileIncludesAcked =
    instanceAcked ||
    [...(detail?.drift ?? []), ...(detail?.missing ?? [])].some(
      (change) => ackedKeys.has(change.key) && reconcileSections.includes(change.section)
    );
  $: lastRemediation = detail?.lastRemediation ?? null;

  // Drift data is client-fetched (no `depends()`), so live events re-run the guarded loader directly.
  const LIVE_RELOAD_DEBOUNCE_MS = 500;

  onMount(() => {
    void loadDetail();

    let timer: number | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        // A manual refresh or suppression save already returns fresh detail; skip so it is
        // not superseded.
        if (refreshing || savingSuppression) return;
        void loadDetail();
      }, LIVE_RELOAD_DEBOUNCE_MS);
    };
    const off = eventsStore.on('drift.updated', (e) => {
      if (e.instanceId === data.instanceId) schedule();
    });
    const offResync = eventsStore.onResync(schedule);

    return () => {
      off();
      offResync();
      clearTimeout(timer);
      clear();
    };
  });
</script>

<svelte:head>
  <title>{detail?.instanceName ?? `Instance ${data.instanceId}`} - Drift Detail - Praxrr</title>
</svelte:head>

<div class="space-y-6">
  <div>
    <a href="/drift" class="text-accent-600 dark:text-accent-500 text-sm font-medium hover:underline">
      ← Back to drift
    </a>
  </div>

  {#if data.instanceId === null || data.error}
    <div
      class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-900/20 dark:text-amber-200"
    >
      {data.error ?? 'Invalid instance ID'}
    </div>
  {:else}
    <DriftDetailHeader
      {detail}
      instanceId={data.instanceId}
      {canReconcile}
      {reconciling}
      {refreshing}
      {loading}
      on:reconcile={reconcile}
      on:refresh={() => refreshNow()}
    />

    {#if loadError || (loading && !detail)}
      <DriftLoadState {loadError} on:retry={loadDetail} />
    {:else if detail}
      <DriftStatusSummary {detail} {lastRemediation} {level} bind:verbose />

      {#if showSuppressionBar && suppression}
        <DriftSuppressionBar
          {suppression}
          {savingSuppression}
          {canAcknowledge}
          {instanceAcked}
          on:acknowledgeAll={acknowledgeAll}
          on:snooze={(event) => snooze(event.detail)}
          on:clear={clearSuppression}
        />
      {/if}

      <DriftReconcilePreview
        {detail}
        {canReconcile}
        {previewState}
        {reconciling}
        {reconcileIncludesAcked}
        on:dismiss={dismissPreview}
        on:applied={handleApplied}
      />

      <DriftChangeSections
        {detail}
        {instanceAcked}
        {ackedKeys}
        {canAcknowledge}
        {savingSuppression}
        {level}
        {verbose}
        on:toggleAck={(event) => toggleEntityAck(event.detail)}
      />

      <DriftRemediationPolicyForm
        {detail}
        {policyMode}
        {policySections}
        {availablePolicySections}
        {savingPolicy}
        {policyInvalid}
        on:save={requestSavePolicy}
      />
    {/if}
  {/if}
</div>

<DriftAutoConfirmModal bind:showAutoConfirm {savingPolicy} {detail} {policySections} on:confirm={savePolicy} />

<DirtyModal />
