<script lang="ts">
  import StatusCard from './StatusCard.svelte';
  import ActionsBar from '#ui/actions/ActionsBar.svelte';
  import ActionButton from '#ui/actions/ActionButton.svelte';
  import Modal from '#ui/modal/Modal.svelte';
  import { Check, ArrowDown, Loader2, Upload, Trash2, Wrench, Sparkles } from 'lucide-svelte';
  import IconCheckbox from '#ui/form/IconCheckbox.svelte';
  import type { GitStatus, RepoInfo, IncomingChanges } from '#utils/git/types.ts';
  import type { DraftEntityChange } from './types';
  import type { components } from '#api/v1.d.ts';
  import FetchErrorNotice from '../../FetchErrorNotice.svelte';
  import type { GitFetchFailure } from '#utils/git/errors.ts';
  import type { ExportPreview } from './exportTypes';
  import type { PageData } from '../$types';
  import IncomingCommitsTable from './IncomingCommitsTable.svelte';
  import IncomingPreviewPanel from './IncomingPreviewPanel.svelte';
  import OutgoingTableSkeleton from './OutgoingTableSkeleton.svelte';
  import OutgoingChangesTable from './OutgoingChangesTable.svelte';
  import ExportPreviewBody from './ExportPreviewBody.svelte';

  export let database: PageData['database'];
  export let loading: boolean;
  export let status: GitStatus | null;
  export let repoInfo: RepoInfo | null;
  export let branches: string[];
  export let incomingChanges: IncomingChanges | null;
  export let previewLoading: boolean;
  export let pulling: boolean;
  export let fetchError: GitFetchFailure | null;
  export let incomingPreview: components['schemas']['IncomingPreview'] | null;
  export let previewStale: boolean;
  export let isDeveloper: boolean;
  export let allSelected: boolean;
  export let selectableKeys: string[];
  export let commitMessage: string;
  export let aiEnabled = false;
  export let generating = false;
  export let handleGenerateMessage: () => Promise<void> = async () => {};
  export let hasIncomingChanges: boolean;
  export let previewing: boolean;
  export let committing: boolean;
  export let dropping: boolean;
  export let repairing: boolean;
  export let draftChanges: DraftEntityChange[];
  export let untrackedOverflow = 0;
  export let selected: Set<string>;
  export let autoSelectedKeys: Set<string>;
  export let showDropModal: boolean;
  export let primaryKeys: string[];
  export let showPreviewModal: boolean;
  export let previewConfirmDisabled: boolean;
  export let previewError: string | null;
  export let previewData: ExportPreview | null;
  export let previewOpCount: number;
  export let selectedOpCount: number;
  export let previewSelectionMismatch: boolean;
  export let previewMessageMismatch: boolean;
  export let handlePull: () => Promise<void>;
  export let handlePreviewIncoming: () => Promise<void>;
  export let toggleAll: () => void;
  export let handlePreview: () => Promise<void>;
  export let requestDrop: () => void;
  export let handleRepair: () => Promise<void>;
  export let toggleRow: (key: string) => void;
  export let handleDropConfirm: () => Promise<void>;
  export let handleDropCancel: () => void;
  export let handleExportConfirm: () => Promise<void>;
  export let handlePreviewCancel: () => void;
</script>

<div class="space-y-6">
  <!-- Status Card -->
  {#if loading || !status}
    <div
      class="mt-6 animate-pulse rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-800"
    >
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-4">
          <div class="h-8 w-8 rounded-lg bg-neutral-200 dark:bg-neutral-700"></div>
          <div class="flex flex-col gap-2">
            <div class="h-4 w-32 rounded bg-neutral-200 dark:bg-neutral-700"></div>
            <div class="h-3 w-24 rounded bg-neutral-200 dark:bg-neutral-700"></div>
          </div>
        </div>
        <div class="flex items-center gap-4">
          <div class="h-8 w-24 rounded-md bg-neutral-200 dark:bg-neutral-700"></div>
        </div>
      </div>
    </div>
  {:else}
    <StatusCard {status} {repoInfo} {branches} {database} onSync={handlePull} />
  {/if}

  <!-- Incoming Changes Section -->
  <section>
    <div class="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <h2 class="flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
        <ArrowDown size={20} />
        Incoming Changes
      </h2>
      {#if incomingChanges?.hasUpdates}
        <div class="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
          <button
            type="button"
            on:click={handlePreviewIncoming}
            disabled={previewLoading || pulling}
            aria-busy={previewLoading}
            class="inline-flex w-full items-center justify-center gap-2 rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            {#if previewLoading}
              <Loader2 size={16} class="animate-spin" />
              Previewing…
            {:else}
              Preview changes
            {/if}
          </button>
          <button
            type="button"
            on:click={handlePull}
            disabled={pulling || previewLoading}
            class="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            {#if pulling}
              <div class="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
              Pulling...
            {:else}
              Pull {incomingChanges.commitsBehind} commit{incomingChanges.commitsBehind === 1 ? '' : 's'}
            {/if}
          </button>
        </div>
      {/if}
    </div>

    {#if !loading && fetchError}
      <div class="mb-3">
        <FetchErrorNotice {fetchError} databaseId={database.id} />
      </div>
    {/if}

    {#if loading}
      <div class="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800">
        <div class="animate-pulse p-8">
          <div class="h-4 w-48 rounded bg-neutral-200 dark:bg-neutral-700"></div>
        </div>
      </div>
    {:else if !incomingChanges?.hasUpdates}
      <div
        class="rounded-lg border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-900"
      >
        <p class="text-neutral-600 dark:text-neutral-400">
          {#if fetchError}
            No incoming changes found locally (the remote could not be checked)
          {:else if database.auto_pull}
            Up to date — updates are pulled automatically
          {:else}
            Up to date
          {/if}
        </p>
      </div>
    {:else}
      <IncomingCommitsTable commits={incomingChanges.commits} repositoryUrl={database.repository_url} />

      {#if previewLoading}
        <p class="sr-only" aria-live="polite">Building incoming preview…</p>
      {:else if incomingPreview}
        <p class="sr-only" aria-live="polite">
          Preview ready: {incomingPreview.summary.totalCreates +
            incomingPreview.summary.totalUpdates +
            incomingPreview.summary.totalDeletes}
          changes, {incomingPreview.predictedConflicts.length} predicted conflicts
        </p>
      {/if}
      <IncomingPreviewPanel {previewLoading} {previewStale} {incomingPreview} onRetry={handlePreviewIncoming} />
    {/if}
  </section>

  <!-- Outgoing Changes Section (Developers Only) -->
  {#if isDeveloper}
    <section>
      <h2 class="mb-3 flex items-center gap-2 text-lg font-semibold text-neutral-900 dark:text-neutral-100">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline>
        </svg>
        Outgoing Changes
      </h2>

      <!-- Actions Bar -->
      {#if loading}
        <div
          class="mb-4 animate-pulse rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-800"
        >
          <div class="flex items-center gap-4">
            <div class="h-9 w-48 rounded-md bg-neutral-200 dark:bg-neutral-700"></div>
            <div class="h-9 w-24 rounded-md bg-neutral-200 dark:bg-neutral-700"></div>
            <div class="h-9 w-24 rounded-md bg-neutral-200 dark:bg-neutral-700"></div>
          </div>
        </div>
      {:else}
        <div class="mb-4">
          <ActionsBar className="w-full">
            <div>
              <button
                type="button"
                on:click={toggleAll}
                aria-pressed={allSelected}
                class="flex h-10 items-center gap-2 border border-neutral-300 bg-white px-3 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50 dark:border-neutral-700/60 dark:bg-neutral-800/50 dark:text-neutral-300 dark:hover:bg-neutral-800"
              >
                <IconCheckbox decorative checked={allSelected} icon={Check} color="blue" shape="circle" />
                Select all ({selectableKeys.length})
              </button>
            </div>

            <div class="flex-1">
              <div
                class="relative flex h-10 w-full items-center border border-neutral-300 bg-white px-3 text-sm text-neutral-600 transition-colors dark:border-neutral-700/60 dark:bg-neutral-800/50 dark:text-neutral-400"
              >
                <input
                  type="text"
                  bind:value={commitMessage}
                  placeholder={hasIncomingChanges ? 'Pull incoming changes first...' : 'Commit message...'}
                  disabled={hasIncomingChanges || generating}
                  class="h-full w-full bg-transparent font-mono text-sm text-neutral-700 placeholder-neutral-400 outline-none disabled:cursor-not-allowed dark:text-neutral-300 dark:placeholder-neutral-500"
                />
              </div>
            </div>

            {#if aiEnabled}
              <div>
                <ActionButton
                  icon={generating ? Loader2 : Sparkles}
                  iconClass={generating ? 'animate-spin' : ''}
                  label={generating ? 'Generating commit message' : 'Generate commit message'}
                  disabled={hasIncomingChanges || generating || selected.size === 0}
                  on:click={handleGenerateMessage}
                />
              </div>
            {/if}

            <div>
              <ActionButton
                icon={previewing ? Loader2 : Upload}
                iconClass={previewing ? 'animate-spin' : ''}
                label={previewing ? 'Preparing preview' : 'Preview export'}
                disabled={hasIncomingChanges || previewing || committing}
                on:click={handlePreview}
              />
            </div>

            <div class="flex">
              <ActionButton
                icon={Trash2}
                variant="danger"
                label="Drop selected changes"
                disabled={dropping}
                on:click={requestDrop}
              />
            </div>

            <div class="flex">
              <ActionButton
                icon={repairing ? Loader2 : Wrench}
                iconClass={repairing ? 'animate-spin' : ''}
                label="Repair legacy export batches"
                disabled={repairing || committing || previewing}
                on:click={handleRepair}
              />
            </div>
          </ActionsBar>
        </div>
      {/if}

      <!-- Outgoing Table -->
      {#if loading}
        <OutgoingTableSkeleton />
      {:else if draftChanges.length === 0}
        <div
          class="rounded-lg border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-900"
        >
          <p class="text-neutral-600 dark:text-neutral-400">No unpublished changes</p>
        </div>
      {:else}
        <OutgoingChangesTable {draftChanges} {selected} {autoSelectedKeys} onToggleRow={toggleRow} />
        {#if untrackedOverflow > 0}
          <p class="mt-2 text-sm text-neutral-600 dark:text-neutral-400" data-testid="untracked-overflow">
            {untrackedOverflow} more untracked file{untrackedOverflow === 1 ? '' : 's'} not listed. Commit, remove, or ignore
            them to see the rest.
          </p>
        {/if}
      {/if}
    </section>
  {/if}
</div>

<Modal
  open={showDropModal}
  header="Drop changes"
  bodyMessage={`Drop ${primaryKeys.length} change${primaryKeys.length === 1 ? '' : 's'}? This cannot be undone.`}
  confirmText="Drop"
  cancelText="Cancel"
  confirmDanger={true}
  loading={dropping}
  on:confirm={handleDropConfirm}
  on:cancel={handleDropCancel}
/>

<Modal
  open={showPreviewModal}
  header="Export preview"
  confirmText="Approve & Export"
  cancelText="Close"
  confirmDisabled={previewConfirmDisabled}
  loading={committing}
  size="2xl"
  height="lg"
  on:confirm={handleExportConfirm}
  on:cancel={handlePreviewCancel}
>
  <svelte:fragment slot="body">
    <ExportPreviewBody
      {previewing}
      {previewError}
      {previewData}
      {commitMessage}
      {previewOpCount}
      {selectedOpCount}
      {previewSelectionMismatch}
      {previewMessageMismatch}
    />
  </svelte:fragment>
</Modal>
