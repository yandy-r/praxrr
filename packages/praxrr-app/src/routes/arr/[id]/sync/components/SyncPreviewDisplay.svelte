<script lang="ts">
  import { AlertTriangle, CheckCircle2, Loader2, RefreshCw } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import Modal from '#ui/modal/Modal.svelte';
  import FormInput from '#ui/form/FormInput.svelte';
  import NarrationBlock from '#ui/narration/NarrationBlock.svelte';
  import SyncOutcomeList from '#ui/sync-history/SyncOutcomeList.svelte';
  import type { NarrationLevel, NarrationLine } from '#shared/narration/index.ts';
  import type { SyncPreviewResult, SyncPreviewSection, SyncPreviewSummary } from '#sync/preview/types.ts';
  import type { SectionType, SyncEntityOutcome } from '#sync/types.ts';
  import { isBlockedPruneRow } from '#shared/sync/managedDeletes.ts';
  import SyncPreviewEntityDiff from './SyncPreviewEntityDiff.svelte';
  import {
    arrLabels,
    formatDateTime,
    getSectionSummaryText,
    sectionLabels,
    type PreviewCoverage,
    type ReviewInvalidation,
    type SectionGroup,
    type StalenessState,
    type SyncPreviewRouteState,
  } from './syncPreviewDisplay.ts';

  export let applying: boolean;
  export let regenerating: boolean;
  export let previewHeading: HTMLHeadingElement | null;
  export let summary: SyncPreviewSummary;
  export let previewState: SyncPreviewRouteState;
  export let loading: boolean;
  export let loadError: string;
  export let preview: SyncPreviewResult | null;
  export let reviewedSections: SyncPreviewSection[];
  export let stalenessText: string;
  export let reviewInvalidation: ReviewInvalidation | null;
  export let invalidationAlert: HTMLDivElement | null;
  export let selectedSectionText: string;
  export let regenerationError: string;
  export let handleRegenerate: () => Promise<void>;
  export let staleness: StalenessState | null;
  export let hasManagedDeletes: boolean;
  export let managedDeleteCount: number;
  export let showExplanationDetails: boolean;
  export let toggleExplanationDetails: () => void;
  export let summaryNarration: NarrationLine;
  export let coverage: PreviewCoverage;
  export let sectionNarrations: readonly NarrationLine[];
  export let sectionGroups: SectionGroup[];
  export let focusSection: SectionType | null;
  export let narrationLevel: NarrationLevel;
  export let applyResultText: string;
  export let applyError: string;
  export let applyRecoveryAction: string;
  export let applyOutcomes: SyncEntityOutcome[];
  export let applySyncHistoryId: number | null;
  export let hasApplyPermission: boolean;
  export let openApply: () => void;
  export let showApplyModal: boolean;
  export let confirmationMatches: boolean;
  export let handleApply: () => Promise<void>;
  export let closeApplyModal: () => void;
  export let instanceName: string;
  export let deleteConfirmText: string;

  function formatSummary(values: SyncPreviewSummary): string {
    const deletes = preview ? managedDeleteCount : values.totalDeletes;
    const parts = [
      `${values.totalCreates} create${values.totalCreates === 1 ? '' : 's'}`,
      `${values.totalUpdates} update${values.totalUpdates === 1 ? '' : 's'}`,
      `${deletes} to delete`,
      `${values.totalUnchanged} unchanged`,
    ];
    return parts.join(' · ');
  }
</script>

<div
  class="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900"
  aria-busy={applying || regenerating}
>
  <div class="border-b border-neutral-200 px-4 py-4 dark:border-neutral-800">
    <div class="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
      <div>
        <h2
          bind:this={previewHeading}
          tabindex="-1"
          class="text-xl font-semibold text-neutral-900 outline-none dark:text-neutral-50"
        >
          Sync Preview
        </h2>
        <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">Review planned sync changes before applying.</p>
      </div>
      <div class="text-xs text-neutral-600 dark:text-neutral-400">
        <span class="font-medium">{formatSummary(summary)}</span>
      </div>
    </div>
  </div>

  <div class="space-y-4 p-4 md:p-6">
    {#if previewState.status === 'idle'}
      <p class="text-sm text-neutral-600 dark:text-neutral-400">
        Generate a preview to see per-entity changes before applying.
      </p>
    {:else if previewState.status === 'error'}
      <div
        class="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300"
      >
        <p>{previewState.error || 'Unable to load preview state'}</p>
        {#if previewState.recoveryAction}
          <p class="mt-1 text-red-600 dark:text-red-400">{previewState.recoveryAction}</p>
        {/if}
      </div>
    {:else if previewState.status === 'generating' || loading}
      <div class="flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-300">
        <Loader2 size={16} class="animate-spin text-blue-600 dark:text-blue-400" />
        <span>Preparing preview...</span>
      </div>
    {:else if loadError}
      <div
        class="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300"
      >
        {loadError}
      </div>
    {:else if !preview}
      <p class="text-sm text-neutral-600 dark:text-neutral-400">No preview loaded yet.</p>
    {:else}
      <div class="space-y-4">
        <div class="space-y-2 text-sm">
          <div class="flex flex-wrap items-center gap-3">
            <div>
              <span class="text-neutral-500 dark:text-neutral-400">Instance:</span>
              <span class="ml-1 font-medium text-neutral-900 dark:text-neutral-100">{preview.instanceName}</span>
            </div>
            <div>
              <span class="text-neutral-500 dark:text-neutral-400">Generated:</span>
              <span class="ml-1 text-neutral-900 dark:text-neutral-100">{formatDateTime(preview.createdAt)}</span>
            </div>
            <div>
              <span class="text-neutral-500 dark:text-neutral-400">Arr:</span>
              <span class="ml-1 text-neutral-900 dark:text-neutral-100">{arrLabels[preview.arrType]}</span>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="text-neutral-500 dark:text-neutral-400">Reviewed sections:</span>
              {#each reviewedSections as section}
                <Badge variant="neutral">{sectionLabels[section]}</Badge>
              {/each}
            </div>
          </div>

          <div class="font-mono text-xs text-neutral-500 dark:text-neutral-400">
            {stalenessText ? `Preview is ${stalenessText}.` : 'No staleness info yet.'}
          </div>
        </div>

        {#if applying}
          <div
            class="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:border-blue-900/40 dark:bg-blue-900/20 dark:text-blue-200"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            <Loader2 size={16} class="animate-spin" />
            <span>Validating reviewed preview…</span>
          </div>
        {/if}

        {#if reviewInvalidation}
          <div
            bind:this={invalidationAlert}
            tabindex="-1"
            role="alert"
            aria-atomic="true"
            class="space-y-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200 dark:focus:ring-offset-neutral-900"
          >
            <div class="flex flex-wrap items-center gap-2">
              <p class="font-semibold">{reviewInvalidation.title}</p>
              <Badge variant="warning">Read-only</Badge>
            </div>
            <p>{reviewInvalidation.message}</p>
            {#if reviewInvalidation.changedSections.length > 0}
              <p>
                Affected reviewed sections:
                {reviewInvalidation.changedSections.map((section) => sectionLabels[section]).join(', ')}.
              </p>
            {/if}
            <p class="font-medium">
              Target: {preview.instanceName} · {arrLabels[preview.arrType]} · {selectedSectionText}
            </p>
            {#if regenerationError}
              <p class="font-medium">{regenerationError}</p>
            {/if}
            <Button
              variant="primary"
              text={regenerating ? 'Generating a new preview…' : 'Generate a new preview'}
              disabled={regenerating || applying}
              icon={regenerating ? Loader2 : RefreshCw}
              iconColor={regenerating ? 'text-white animate-spin' : 'text-white'}
              onclick={handleRegenerate}
            />
          </div>
        {/if}

        {#if staleness && staleness.shouldWarn && !staleness.shouldBlock}
          <div
            class="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/40 dark:bg-amber-900/20 dark:text-amber-200"
          >
            <AlertTriangle size={16} class="mt-0.5" />
            <div>
              <p class="font-medium">Preview is stale.</p>
              <p>This snapshot is older than 5 minutes. Re-generating now is recommended before applying.</p>
            </div>
          </div>
        {/if}

        {#if staleness?.shouldBlock}
          <div
            class="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300"
          >
            <AlertTriangle size={16} class="mt-0.5" />
            <div>
              <p class="font-medium">Preview is too old to apply.</p>
              <p>This preview is over 30 minutes old. Generate a fresh preview before applying.</p>
            </div>
          </div>
        {/if}

        {#if hasManagedDeletes}
          <div
            class="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300"
          >
            <AlertTriangle size={16} class="mt-0.5" />
            <div>
              <p class="font-medium">Managed deletions will be applied.</p>
              <p>
                This preview deletes {managedDeleteCount} Praxrr-managed
                {managedDeleteCount === 1 ? 'item' : 'items'}. You will confirm before anything is removed. Items you
                made in Arr are left untouched.
              </p>
            </div>
          </div>
        {/if}

        <section
          id="sync-preview-decision-log"
          class="space-y-3 rounded-md border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-700 dark:bg-neutral-800/40"
          aria-labelledby="sync-preview-planned-changes-heading"
        >
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3
                id="sync-preview-planned-changes-heading"
                class="font-semibold text-neutral-900 dark:text-neutral-100"
              >
                Planned changes
              </h3>
              <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                Decision log for preview generation. These entries are not confirmed apply outcomes.
              </p>
            </div>
            <button
              type="button"
              class="rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-100 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
              aria-expanded={showExplanationDetails}
              aria-controls="sync-preview-explanation-details"
              onclick={toggleExplanationDetails}
            >
              {showExplanationDetails ? 'Hide explanation details' : 'Show explanation details'}
            </button>
          </div>

          <div id="sync-preview-explanation-details" class="space-y-3">
            <NarrationBlock line={summaryNarration} verbose={showExplanationDetails} />

            <div class="flex flex-wrap items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
              <Badge variant={coverage.status === 'partial' ? 'warning' : 'neutral'}>{coverage.label}</Badge>
              <span>{coverage.detail}</span>
            </div>

            {#if sectionNarrations.length > 0}
              <div class="space-y-2 border-t border-neutral-200 pt-3 dark:border-neutral-700">
                {#each sectionNarrations as line}
                  <NarrationBlock {line} verbose={showExplanationDetails} />
                {/each}
              </div>
            {/if}
          </div>
        </section>

        {#if coverage.status === 'complete' && summary.totalCreates === 0 && summary.totalUpdates === 0 && (preview ? managedDeleteCount : summary.totalDeletes) === 0 && summary.totalUnchanged > 0}
          <div
            class="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-900/20 dark:text-emerald-200"
          >
            <CheckCircle2 size={16} class="mt-0.5" />
            <p>All synced entities are already up to date. No changes are planned.</p>
          </div>
        {/if}

        {#if sectionGroups.length === 0}
          <p class="text-sm text-neutral-600 dark:text-neutral-400">
            {#if focusSection && focusSection === 'metadataProfiles' && !preview?.sections?.length}
              Configure and save metadata profile settings first, then generate a new preview.
            {:else}
              No section-level entity changes are available from the supplied preview data.
            {/if}
          </p>
        {:else}
          <div class="space-y-3">
            {#each sectionGroups as sectionGroup}
              <div
                class="rounded-md border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-700 dark:bg-neutral-800/40"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h3 class="font-semibold text-neutral-900 dark:text-neutral-100">
                    {sectionGroup.title}
                  </h3>
                  <div class="text-xs text-neutral-600 dark:text-neutral-400">
                    {getSectionSummaryText(sectionGroup.actionSummary)}
                  </div>
                </div>

                <div class="mt-3 space-y-2">
                  {#each sectionGroup.entities as entity}
                    <SyncPreviewEntityDiff
                      {entity}
                      arrType={preview.arrType}
                      section={sectionGroup.section}
                      level={narrationLevel}
                      defaultExpanded={entity.action !== 'unchanged'}
                      keptInUse={sectionGroup.section === 'qualityProfiles' &&
                        isBlockedPruneRow(entity, preview.qualityProfiles?.blockedPrunes)}
                    />
                  {/each}
                </div>
                {#if sectionGroup.section === 'qualityProfiles' && (preview.qualityProfiles?.blockedPrunes?.length ?? 0) > 0}
                  <div class="mt-3 space-y-2">
                    <h4 class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                      Kept (in use)
                      <span class="text-neutral-500 dark:text-neutral-400">
                        ({preview.qualityProfiles?.blockedPrunes?.length ?? 0})
                      </span>
                    </h4>
                    <ul class="space-y-1">
                      {#each preview.qualityProfiles?.blockedPrunes ?? [] as blocked (`${blocked.entityType}:${blocked.remoteId}`)}
                        <li
                          class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-900/20 dark:text-amber-100"
                        >
                          <span class="font-medium">{blocked.name}</span>
                          <span class="text-amber-800 dark:text-amber-200"> — {blocked.reason}</span>
                        </li>
                      {/each}
                    </ul>
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        {/if}

        {#if applyResultText}
          <div
            class="rounded-md border px-3 py-2 text-sm {applyError
              ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/40 dark:bg-red-900/20 dark:text-red-300'
              : 'border-neutral-200 bg-neutral-50 text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800/40 dark:text-neutral-300'}"
          >
            <p class="font-medium">Apply result</p>
            <p class="mt-1">{applyResultText}</p>
            {#if applyError && applyRecoveryAction}
              <p class="mt-1">{applyRecoveryAction}</p>
            {/if}
          </div>
        {/if}

        {#if applyOutcomes.length > 0}
          <div class="space-y-2 rounded-md border border-neutral-200 px-3 py-3 dark:border-neutral-700">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                Confirmed apply outcomes <span class="text-neutral-500 dark:text-neutral-400">
                  ({applyOutcomes.length})
                </span>
              </p>
              {#if applySyncHistoryId !== null}
                <a
                  href={`/sync-history/${applySyncHistoryId}`}
                  class="text-accent-600 dark:text-accent-500 text-xs font-medium hover:underline"
                >
                  View in sync history →
                </a>
              {/if}
            </div>
            <p class="text-xs text-neutral-500 dark:text-neutral-400">
              What the Arr instance actually did — separate from the planned changes above.
            </p>
            <SyncOutcomeList outcomes={applyOutcomes} />
          </div>
        {/if}

        <div class="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <div class="text-xs text-neutral-500 dark:text-neutral-400">
            Apply reruns the eligible selected sections; planned entries above are not confirmed outcomes.
          </div>
          <div class="flex items-center gap-2">
            <Button
              variant="primary"
              disabled={!hasApplyPermission}
              icon={applying ? Loader2 : CheckCircle2}
              iconColor={applying ? 'text-white animate-spin' : 'text-white'}
              on:click={openApply}
              text={applying ? 'Validating reviewed preview…' : 'Apply Preview'}
            />
          </div>
        </div>
      </div>
    {/if}
  </div>
</div>

<Modal
  open={showApplyModal}
  header={hasManagedDeletes ? 'Confirm Destructive Preview Apply' : 'Confirm Preview Apply'}
  confirmText={hasManagedDeletes ? 'Apply Deletions' : 'Apply Changes'}
  confirmDanger={hasManagedDeletes}
  confirmDisabled={applying || !!reviewInvalidation || (hasManagedDeletes && !confirmationMatches)}
  loading={applying}
  on:confirm={handleApply}
  on:cancel={closeApplyModal}
  size="md"
>
  <div slot="body" class="space-y-3">
    <p class="text-sm text-neutral-600 dark:text-neutral-400">
      You are about to apply the planned changes to <strong>{preview?.instanceName ?? instanceName}</strong>.
    </p>

    {#if preview}
      <div class="space-y-1 text-sm text-neutral-700 dark:text-neutral-300">
        <p><strong>Target:</strong> {preview.instanceName} · {arrLabels[preview.arrType]}</p>
        <p><strong>Reviewed sections:</strong> {selectedSectionText}</p>
      </div>
      <p class="text-sm text-neutral-600 dark:text-neutral-400">
        Praxrr will first verify that the reviewed PCD and live {arrLabels[preview.arrType]} evidence still match.
      </p>
    {/if}

    <p class="text-sm font-medium text-neutral-800 dark:text-neutral-200">
      Planned changes: {formatSummary(summary)}
    </p>

    {#if staleness?.shouldWarn}
      <div
        class="rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-800 dark:border-amber-900/40 dark:bg-amber-900/20 dark:text-amber-200"
      >
        This preview is {stalenessText}. Re-generate if you need fresher data.
      </div>
    {/if}

    {#if hasManagedDeletes}
      <div class="space-y-2">
        <p class="text-sm text-red-700 dark:text-red-200">
          This will delete {managedDeleteCount} Praxrr-managed
          {managedDeleteCount === 1 ? 'item' : 'items'}. Items you made in Arr are left untouched. To continue, type the
          instance name exactly:
          <strong class="ml-1">{preview?.instanceName ?? (instanceName || 'instance')}</strong>
        </p>
        <FormInput
          label="Type instance name to confirm"
          name="delete-preview-confirm"
          bind:value={deleteConfirmText}
          required
          disabled={applying}
        />
      </div>
    {/if}
  </div>
</Modal>
