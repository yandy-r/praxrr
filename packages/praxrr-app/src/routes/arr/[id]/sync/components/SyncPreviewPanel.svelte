<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { createEventDispatcher, onMount, tick } from 'svelte';
  import { alertStore } from '$alerts/store.ts';
  import { narrateSyncPreviewSummary, narrateSyncSectionOutcome } from '$shared/narration/index.ts';
  import type { NarrationLevel, NarrationLine } from '$shared/narration/index.ts';
  import { countManagedDeletes } from '$shared/sync/managedDeletes.ts';
  import type { SyncPreviewSection, SyncPreviewSummary, SyncPreviewResult } from '$sync/preview/types.ts';
  import type { SectionType, SyncEntityOutcome } from '$sync/types.ts';
  import type { components } from '$api/v1.d.ts';
  import { getRememberedSyncPreviewRequest, rememberSyncPreviewRequest } from './SyncPreviewTrigger.svelte';
  import SyncPreviewDisplay from './SyncPreviewDisplay.svelte';
  import {
    arrLabels,
    collectSectionGroups,
    formatAge,
    resolveCoverage,
    sectionLabels,
    UNAVAILABLE_PREVIEW_COVERAGE,
    type PreviewCoverage,
    type ReviewInvalidation,
    type SectionGroup,
    type StalenessState,
    type SyncPreviewApplyInvalidationCode,
    type SyncPreviewRouteState,
  } from './syncPreviewDisplay.ts';

  type SyncPreviewApplyResponse = components['schemas']['SyncPreviewApplyResponse'];
  type SyncPreviewApplyErrorResponse = components['schemas']['SyncPreviewApplyErrorResponse'];
  type SyncPreviewApplyInvalidatedResponse = components['schemas']['SyncPreviewApplyInvalidatedResponse'];

  const PREVIEW_STALE_WARNING_MS = 5 * 60 * 1000;
  const PREVIEW_STALE_BLOCK_MS = 30 * 60 * 1000;
  const EMPTY_PREVIEW_SUMMARY: SyncPreviewSummary = {
    totalCreates: 0,
    totalUpdates: 0,
    totalDeletes: 0,
    totalUnchanged: 0,
  };

  export let previewState: SyncPreviewRouteState;
  export let instanceName = '';
  export let focusSection: SectionType | null = null;
  /**
   * Endpoint "Generate a new preview" POSTs to after an invalidated apply. Defaults to the plain
   * sync preview; the drift page passes `/api/v1/drift/{id}/reconcile` so a regenerated preview
   * stays drift-tagged (the server owns that link — the remembered request body is reused as-is).
   */
  export let regenerateEndpoint = '/api/v1/sync/preview';

  /** Fired after a successful apply; existing callers ignore it. */
  const dispatch = createEventDispatcher<{ applied: { syncHistoryId: number | null } }>();

  let preview: SyncPreviewResult | null = null;
  let loading = false;
  let loadError = '';
  let activePreviewId: string | null = null;
  let sectionGroups: SectionGroup[] = [];
  let summary: SyncPreviewSummary = EMPTY_PREVIEW_SUMMARY;
  let managedDeleteCount = 0;
  let hasManagedDeletes = false;
  let hasApplyPermission = false;

  let stalenessNow = Date.now();
  let staleness: StalenessState | null = null;
  let stalenessText = '';
  let showApplyModal = false;
  let deleteConfirmText = '';
  let applying = false;
  let regenerating = false;
  let regenerationError = '';
  let applyError = '';
  let reviewInvalidation: ReviewInvalidation | null = null;
  let invalidationAlert: HTMLDivElement | null = null;
  let previewHeading: HTMLHeadingElement | null = null;
  let confirmationMatches = false;
  let showExplanationDetails = false;
  let narrationLevel: NarrationLevel = 'summary';
  let summaryNarration: NarrationLine = narrateSyncPreviewSummary(EMPTY_PREVIEW_SUMMARY, 'summary');
  let sectionNarrations: readonly NarrationLine[] = [];
  let coverage: PreviewCoverage = UNAVAILABLE_PREVIEW_COVERAGE;
  let applyResultText = '';
  let applyRecoveryAction = '';
  let applyOutcomes: SyncEntityOutcome[] = [];
  let applySyncHistoryId: number | null = null;
  let reviewedSections: SyncPreviewSection[] = [];
  let selectedSectionText = '';
  let observedRoutePreviewId: string | null = null;

  const invalidationCodes = new Set<SyncPreviewApplyInvalidationCode>([
    'pcd_drift',
    'arr_drift',
    'pcd_and_arr_drift',
    'scope_drift',
    'unverifiable_review',
  ]);
  const previewSections = new Set<SyncPreviewSection>([
    'qualityProfiles',
    'delayProfiles',
    'mediaManagement',
    'metadataProfiles',
  ]);

  onMount(() => {
    const timer = setInterval(() => {
      stalenessNow = Date.now();
    }, 15000);

    return () => {
      clearInterval(timer);
    };
  });

  function evaluateStaleness(createdAt: string, nowMs: number): StalenessState | null {
    const createdMs = Date.parse(createdAt);
    if (Number.isNaN(createdMs)) {
      return null;
    }

    const ageMs = Math.max(0, nowMs - createdMs);
    return {
      ageMs,
      shouldWarn: ageMs >= PREVIEW_STALE_WARNING_MS,
      shouldBlock: ageMs >= PREVIEW_STALE_BLOCK_MS,
    };
  }

  function toggleExplanationDetails() {
    showExplanationDetails = !showExplanationDetails;
  }

  function resolveReviewedSections(snapshot: SyncPreviewResult): SyncPreviewSection[] {
    if (snapshot.sectionOutcomes.length === 0) {
      return snapshot.failure ? [] : [...snapshot.sections];
    }

    const successful = new Set(
      snapshot.sectionOutcomes
        .filter((outcome) => outcome.failure === null && !outcome.skipped)
        .map((outcome) => outcome.section)
    );
    return snapshot.sections.filter((section) => successful.has(section));
  }

  function isInvalidatedResponse(payload: unknown): payload is SyncPreviewApplyInvalidatedResponse {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
    const candidate = payload as Record<string, unknown>;
    return (
      typeof candidate.code === 'string' &&
      invalidationCodes.has(candidate.code as SyncPreviewApplyInvalidationCode) &&
      candidate.regenerateRequired === true &&
      Array.isArray(candidate.changedSections) &&
      candidate.changedSections.every(
        (section) => typeof section === 'string' && previewSections.has(section as SyncPreviewSection)
      ) &&
      Array.isArray(candidate.changedEvidence)
    );
  }

  function recoveryFor(
    code: SyncPreviewApplyInvalidationCode,
    arrLabel: string,
    changedSections: readonly SyncPreviewSection[]
  ): ReviewInvalidation {
    switch (code) {
      case 'pcd_drift':
        return {
          code,
          title: 'Review invalidated: PCD changed',
          message:
            'Desired PCD data changed after this preview was generated. Nothing was applied. Generate a new preview and review the updated desired changes before applying.',
          changedSections,
        };
      case 'arr_drift':
        return {
          code,
          title: `Review invalidated: live ${arrLabel} data changed`,
          message: `Live ${arrLabel} data changed after this preview was generated. Nothing was applied. Generate a new preview and review the updated current state before applying.`,
          changedSections,
        };
      case 'pcd_and_arr_drift':
        return {
          code,
          title: `Review invalidated: PCD and live ${arrLabel} data changed`,
          message: `Both desired PCD data and live ${arrLabel} data changed after this preview was generated. Nothing was applied. Generate a new preview and review all updated changes before applying.`,
          changedSections,
        };
      case 'scope_drift':
        return {
          code,
          title: 'Review invalidated: target or scope changed',
          message:
            'Praxrr could not verify this preview for the same instance, Arr type, and reviewed sections. Nothing was applied. Generate a new preview from the intended instance and review it before applying.',
          changedSections,
        };
      case 'unverifiable_review':
        return {
          code,
          title: 'Could not verify the reviewed preview',
          message: `Praxrr could not safely compare the reviewed preview with current PCD and live ${arrLabel} data. Nothing was applied. Generate a new preview and review it before applying. If preview generation also fails, check PCD and ${arrLabel} connectivity.`,
          changedSections,
        };
      default: {
        const exhaustive: never = code;
        return exhaustive;
      }
    }
  }

  function isPreviewResult(payload: unknown): payload is SyncPreviewResult {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
    const candidate = payload as Partial<SyncPreviewResult>;
    return (
      typeof candidate.id === 'string' &&
      typeof candidate.instanceId === 'number' &&
      typeof candidate.instanceName === 'string' &&
      typeof candidate.arrType === 'string' &&
      Array.isArray(candidate.sections) &&
      Array.isArray(candidate.sectionOutcomes) &&
      !!candidate.summary
    );
  }

  async function loadPreview(previewId: string) {
    activePreviewId = previewId;
    loading = true;
    loadError = '';
    showExplanationDetails = false;

    try {
      const response = await fetch(`/api/v1/sync/preview/${previewId}`);
      const payload = (await response.json().catch(() => null)) as SyncPreviewResult | { error: string } | null;
      if (activePreviewId !== previewId) return;
      if (!response.ok || !payload || !('id' in payload)) {
        loadError =
          payload && 'error' in payload && typeof payload.error === 'string'
            ? payload.error
            : 'Failed to fetch preview details.';
        preview = null;
        return;
      }

      preview = payload;
      reviewInvalidation = null;
      regenerationError = '';
    } catch {
      if (activePreviewId !== previewId) return;
      loadError = 'Failed to fetch preview details.';
      preview = null;
    } finally {
      if (activePreviewId === previewId) {
        loading = false;
      }
    }
  }

  async function handleApply() {
    if (!preview || applying || reviewInvalidation) return;

    if (countManagedDeletes(preview) > 0 && deleteConfirmText !== preview.instanceName) return;

    showApplyModal = false;
    applying = true;
    applyError = '';
    applyResultText = '';
    applyRecoveryAction = '';
    applyOutcomes = [];
    applySyncHistoryId = null;

    try {
      const response = await fetch(`/api/v1/sync/preview/${preview.id}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sections: reviewedSections }),
      });
      const payload = (await response.json().catch(() => null)) as unknown;

      if (response.status === 422 && isInvalidatedResponse(payload)) {
        const safeRecovery = recoveryFor(payload.code, arrLabels[preview.arrType], payload.changedSections);
        reviewInvalidation = safeRecovery;
        applyError = safeRecovery.message;
        alertStore.add('error', safeRecovery.message);
        await tick();
        invalidationAlert?.focus();
        return;
      }

      // Capture confirmed outcomes even on a partial/failed apply — they must never be dropped.
      if (payload && typeof payload === 'object' && 'outcomes' in payload) {
        const applyPayload = payload as SyncPreviewApplyResponse;
        applyOutcomes = applyPayload.outcomes;
        applySyncHistoryId = applyPayload.syncHistoryId;
      }

      if (
        !response.ok ||
        !payload ||
        typeof payload !== 'object' ||
        !('success' in payload) ||
        payload.success === false
      ) {
        const errorPayload = payload as
          SyncPreviewApplyErrorResponse | (SyncPreviewApplyResponse & { success: false }) | null;
        // Both apply failure shapes carry a typed, safe reason; never surface raw error text.
        const reason =
          errorPayload && 'failure' in errorPayload && errorPayload.failure
            ? errorPayload.failure
            : errorPayload && 'results' in errorPayload
              ? errorPayload.results.failure
              : null;
        applyRecoveryAction = reason?.recoveryAction ?? '';
        throw new Error(reason?.message ?? 'Failed to apply preview.');
      }

      const applyPayload = payload as SyncPreviewApplyResponse;

      if (applyPayload.staleWarning) {
        alertStore.add('warning', applyPayload.staleWarning);
      }

      applyResultText =
        applyPayload.results.status === 'skipped'
          ? 'The apply job was skipped.'
          : `The apply job completed. ${applyOutcomes.length} confirmed entity outcome(s) recorded.`;

      alertStore.add('success', 'Preview applied');
      await invalidateAll();
      await loadPreview(preview.id);
      deleteConfirmText = '';
      dispatch('applied', { syncHistoryId: applySyncHistoryId });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to apply preview.';
      applyError = message;
      applyResultText = `The apply request failed: ${message}`;
      alertStore.add('error', message);
    } finally {
      applying = false;
    }
  }

  async function handleRegenerate() {
    if (!preview || applying || regenerating) return;

    regenerating = true;
    regenerationError = '';
    const requestBody =
      getRememberedSyncPreviewRequest(preview.id) ??
      JSON.stringify({ instanceId: preview.instanceId, sections: [...preview.sections] });

    try {
      const response = await fetch(regenerateEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
      });
      const payload = (await response.json().catch(() => null)) as unknown;
      if (!response.ok || !isPreviewResult(payload)) {
        const failure =
          payload &&
          typeof payload === 'object' &&
          'failure' in payload &&
          payload.failure &&
          typeof payload.failure === 'object'
            ? (payload.failure as Record<string, unknown>)
            : null;
        const message =
          failure && typeof failure.message === 'string'
            ? failure.message
            : payload && typeof payload === 'object' && 'error' in payload && typeof payload.error === 'string'
              ? payload.error
              : 'Failed to generate a new preview.';
        throw new Error(message);
      }

      rememberSyncPreviewRequest(payload.id, requestBody);
      activePreviewId = payload.id;
      preview = payload;
      reviewInvalidation = null;
      applyError = '';
      applyResultText = '';
      deleteConfirmText = '';
      alertStore.add('success', 'New preview ready. Review the changes before applying.');
      await tick();
      previewHeading?.focus();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to generate a new preview.';
      regenerationError = message;
      alertStore.add('error', message);
    } finally {
      regenerating = false;
    }
  }

  function openApply() {
    deleteConfirmText = '';
    showApplyModal = true;
  }

  function closeApplyModal() {
    showApplyModal = false;
    deleteConfirmText = '';
  }

  $: summary = preview?.summary ?? previewState.summary ?? EMPTY_PREVIEW_SUMMARY;
  $: narrationLevel = showExplanationDetails ? 'verbose' : 'summary';
  $: summaryNarration = narrateSyncPreviewSummary(
    preview ? { ...summary, totalDeletes: managedDeleteCount } : summary,
    narrationLevel
  );
  $: coverage = preview ? resolveCoverage(preview) : UNAVAILABLE_PREVIEW_COVERAGE;
  $: sectionNarrations = preview
    ? preview.sectionOutcomes
        .filter((outcome) => showExplanationDetails || outcome.failure !== null || outcome.skipped)
        .map((outcome) => narrateSyncSectionOutcome(outcome, narrationLevel))
    : [];
  $: stalenessText = staleness ? formatAge(staleness.ageMs) : '';
  $: sectionGroups = (() => {
    if (!preview) return [];
    const groups = collectSectionGroups(preview);
    if (!focusSection) return groups;

    const focusedGroups = groups.filter((group) => group.section === focusSection);
    return focusedGroups.length > 0 ? focusedGroups : groups;
  })();
  $: staleness = preview ? evaluateStaleness(preview.createdAt, stalenessNow) : null;
  $: confirmationMatches = !!preview && deleteConfirmText === preview.instanceName;
  $: reviewedSections = preview ? resolveReviewedSections(preview) : [];
  $: selectedSectionText = reviewedSections.map((section) => sectionLabels[section]).join(', ');
  $: hasApplyPermission =
    !!preview &&
    preview.status === 'ready' &&
    reviewedSections.length > 0 &&
    !applying &&
    !regenerating &&
    !reviewInvalidation &&
    !staleness?.shouldBlock;
  $: managedDeleteCount = preview ? countManagedDeletes(preview) : 0;
  $: hasManagedDeletes = managedDeleteCount > 0;

  $: if (previewState.status === 'ready' && previewState.previewId) {
    if (previewState.previewId !== observedRoutePreviewId) {
      observedRoutePreviewId = previewState.previewId;
      void loadPreview(previewState.previewId);
    }
  } else {
    observedRoutePreviewId = null;
    activePreviewId = null;
    preview = null;
    loadError = previewState.error ?? '';
    applyResultText = '';
    applyOutcomes = [];
    applySyncHistoryId = null;
  }
</script>

<SyncPreviewDisplay
  {applying}
  {regenerating}
  bind:previewHeading
  {summary}
  {previewState}
  {loading}
  {loadError}
  {preview}
  {reviewedSections}
  {stalenessText}
  {reviewInvalidation}
  bind:invalidationAlert
  {selectedSectionText}
  {regenerationError}
  {handleRegenerate}
  {staleness}
  {hasManagedDeletes}
  {managedDeleteCount}
  {showExplanationDetails}
  {toggleExplanationDetails}
  {summaryNarration}
  {coverage}
  {sectionNarrations}
  {sectionGroups}
  {focusSection}
  {narrationLevel}
  {applyResultText}
  {applyError}
  {applyRecoveryAction}
  {applyOutcomes}
  {applySyncHistoryId}
  {hasApplyPermission}
  {openApply}
  {showApplyModal}
  {confirmationMatches}
  {handleApply}
  {closeApplyModal}
  {instanceName}
  bind:deleteConfirmText
/>
