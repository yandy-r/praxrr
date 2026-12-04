<script lang="ts">
  import StatusCard from './components/StatusCard.svelte';
  import ActionsBar from '$ui/actions/ActionsBar.svelte';
  import ActionButton from '$ui/actions/ActionButton.svelte';
  import Modal from '$ui/modal/Modal.svelte';
  import { Check, ArrowDown, Loader2, Upload, Trash2, Wrench } from 'lucide-svelte';
  import IconCheckbox from '$ui/form/IconCheckbox.svelte';
  import { afterNavigate } from '$app/navigation';
  import { deserialize } from '$app/forms';
  import { alertStore } from '$alerts/store';
  import type { PageData } from './$types';
  import type { GitStatus, RepoInfo, IncomingChanges } from '$utils/git/types';
  import type { DraftEntityChange } from './components/types';
  import type { components } from '$api/v1.d.ts';
  import FetchErrorNotice from '../FetchErrorNotice.svelte';
  import type { GitFetchFailure } from '$utils/git/errors';
  import {
    buildSelectionKey,
    buildGroupMap,
    getGroupKeys,
    buildDependencyMap,
    buildAutoSelectedKeys,
    formatEntity,
  } from './components/changesHelpers';
  import type { ActionResult, ExportPreview } from './components/exportTypes';
  import IncomingCommitsTable from './components/IncomingCommitsTable.svelte';
  import IncomingPreviewPanel from './components/IncomingPreviewPanel.svelte';
  import OutgoingTableSkeleton from './components/OutgoingTableSkeleton.svelte';
  import OutgoingChangesTable from './components/OutgoingChangesTable.svelte';
  import ExportPreviewBody from './components/ExportPreviewBody.svelte';

  type IncomingPreview = components['schemas']['IncomingPreview'];

  export let data: PageData;
  let loading = true;
  let pulling = false;
  let status: GitStatus | null = null;
  let incomingChanges: IncomingChanges | null = null;
  let fetchError: GitFetchFailure | null = null;
  let draftChanges: DraftEntityChange[] = [];
  let branches: string[] = [];
  let repoInfo: RepoInfo | null = null;
  let primarySelected = new Set<string>();
  let selected = new Set<string>();
  let commitMessage = '';
  let committing = false;
  let dropping = false;
  let repairing = false;
  let showDropModal = false;
  let previewing = false;
  let showPreviewModal = false;
  let previewError: string | null = null;
  let previewData: ExportPreview | null = null;
  let previewSelectionKey: string | null = null;
  let selectionKey = '';
  let previewSelectionMismatch = false;
  let previewMessageMismatch = false;
  let previewConfirmDisabled = true;
  let previewOpCount = 0;
  let incomingPreview: IncomingPreview | null = null;
  let previewLoading = false;
  let previewStale = false;
  let previewGeneration = 0;
  let previewedDatabaseId = data.database.id;

  $: isDeveloper = data.isDeveloper;
  $: hasIncomingChanges = incomingChanges?.hasUpdates ?? false;
  $: selectableChanges = draftChanges.filter((change) => !change.generated);
  $: selectableKeys = selectableChanges.map((change) => change.key);
  $: selectedPrimaryCount = selectableKeys.filter((key) => primarySelected.has(key)).length;
  $: selectedCount = Array.from(selected).length;
  $: allSelected = selectableKeys.length > 0 && selectedPrimaryCount === selectableKeys.length;
  $: primaryKeys = Array.from(primarySelected);
  $: selectedKeys = Array.from(selected);
  $: selectedChanges = draftChanges.filter((change) => selected.has(change.key));
  $: selectionKey = buildSelectionKey(collectOpIds()) + '|' + collectFilePaths().sort().join(',');
  $: previewSelectionMismatch = !!previewData?.ok && !!previewSelectionKey && selectionKey !== previewSelectionKey;
  $: previewMessageMismatch =
    !!previewData?.ok && !!previewData?.commitMessage && commitMessage.trim() !== previewData.commitMessage;
  $: previewConfirmDisabled =
    previewing || committing || !previewData?.ok || previewSelectionMismatch || previewMessageMismatch;
  $: previewOpCount = previewData?.opCount ?? previewData?.opIds?.length ?? 0;
  $: selectedOpCount = collectOpIds().length;
  $: if (data.database.id !== previewedDatabaseId) {
    previewedDatabaseId = data.database.id;
    resetIncomingPreview();
  }
  $: changeByKey = new Map(draftChanges.map((change) => [change.key, change]));
  $: groupMap = buildGroupMap(draftChanges);
  $: dependencyMap = buildDependencyMap(draftChanges);
  $: selected = expandSelection(primarySelected);
  $: autoSelectedKeys = buildAutoSelectedKeys(selected, primarySelected);

  async function fetchChanges() {
    resetIncomingPreview();
    loading = true;
    try {
      const response = await fetch(`/api/databases/${data.database.id}/changes`);
      if (response.ok) {
        const result = await response.json();
        status = result.status;
        incomingChanges = result.incomingChanges;
        fetchError = result.fetchError ?? null;
        draftChanges = result.draftChanges || [];
        branches = result.branches;
        repoInfo = result.repoInfo;
      }
    } finally {
      loading = false;
    }
  }

  afterNavigate(() => {
    resetIncomingPreview();
    fetchChanges();
  });

  async function parseActionResult(response: Response): Promise<ActionResult | null> {
    const text = await response.text();
    if (!text) return null;
    try {
      return deserialize(text) as ActionResult;
    } catch {
      try {
        return JSON.parse(text) as ActionResult;
      } catch {
        return null;
      }
    }
  }

  function toggleAll() {
    if (allSelected) {
      primarySelected = new Set();
    } else {
      primarySelected = new Set(selectableKeys);
    }
  }

  function toggleRow(key: string) {
    const change = changeByKey.get(key);
    if (!change || change.generated) return;

    const groupKeys = getSelectableGroupKeys(change, groupMap);
    const newSelected = new Set(primarySelected);
    const isSelected = groupKeys.some((groupKey) => newSelected.has(groupKey));
    for (const groupKey of groupKeys) {
      if (isSelected) {
        newSelected.delete(groupKey);
      } else {
        newSelected.add(groupKey);
      }
    }

    if (!isSelected) {
      const expanded = expandSelection(newSelected);
      const primaryAdded = new Set(groupKeys);
      const autoAdded = Array.from(expanded).filter(
        (expandedKey) => !selected.has(expandedKey) && !primaryAdded.has(expandedKey)
      );
      const autoAddedDetails = autoAdded
        .map((depKey) => changeByKey.get(depKey))
        .filter((dep): dep is DraftEntityChange => Boolean(dep) && !dep!.generated);

      if (autoAddedDetails.length > 0) {
        const label = autoAddedDetails.map((dep) => `${formatEntity(dep.entity)} "${dep.name}"`).join(', ');
        const noun = autoAddedDetails.length === 1 ? 'dependency' : 'dependencies';
        alertStore.add('info', `Auto-selected ${autoAddedDetails.length} ${noun}: ${label}`);
      }
    }

    primarySelected = newSelected;
  }

  function collectOpIds(): number[] {
    const opIds = new Set<number>();
    for (const change of selectedChanges) {
      for (const op of change.ops) {
        opIds.add(op.id);
      }
    }
    return Array.from(opIds).sort((a, b) => a - b);
  }

  function collectFilePaths(): string[] {
    return selectedChanges.filter((change) => change.entity === 'file').map((change) => change.name);
  }

  function getSelectableGroupKeys(change: DraftEntityChange, map: Map<string, string[]>): string[] {
    const keys = getGroupKeys(change, map);
    return keys.filter((key) => {
      const entry = changeByKey.get(key);
      return entry && !entry.generated;
    });
  }

  function expandSelection(keys: Set<string>): Set<string> {
    const expanded = new Set<string>();
    const queue = Array.from(keys);

    while (queue.length > 0) {
      const key = queue.pop();
      if (!key || expanded.has(key)) continue;
      expanded.add(key);

      const change = changeByKey.get(key);
      if (!change) continue;

      for (const groupKey of getGroupKeys(change, groupMap)) {
        if (!expanded.has(groupKey)) {
          queue.push(groupKey);
        }
      }

      const deps = dependencyMap.get(key) ?? [];
      for (const depKey of deps) {
        if (!expanded.has(depKey)) {
          queue.push(depKey);
        }
      }
    }

    return expanded;
  }

  function buildDropKeys(): Set<string> {
    const keysToDrop = new Set<string>();
    for (const key of primaryKeys) {
      const change = changeByKey.get(key);
      if (!change) continue;
      if (change.groupId && groupMap.has(change.groupId)) {
        for (const groupKey of groupMap.get(change.groupId) ?? []) {
          keysToDrop.add(groupKey);
        }
      } else {
        keysToDrop.add(change.key);
      }
    }
    return keysToDrop;
  }

  async function handlePreview() {
    if (hasIncomingChanges) {
      alertStore.add('warning', 'Pull incoming changes before exporting.');
      return;
    }
    if (selectedChanges.length === 0) {
      alertStore.add('warning', 'Select at least one change to export.');
      return;
    }
    if (!commitMessage.trim()) {
      alertStore.add('warning', 'Commit message required before exporting.');
      return;
    }

    previewing = true;
    previewError = null;
    previewData = null;
    previewSelectionKey = null;
    showPreviewModal = true;
    try {
      const opIds = collectOpIds();
      const filePaths = collectFilePaths();

      const formData = new FormData();
      for (const opId of opIds) {
        formData.append('opIds', String(opId));
      }
      for (const fp of filePaths) {
        formData.append('filePaths', fp);
      }
      formData.append('message', commitMessage.trim());

      const response = await fetch('?/preview', {
        method: 'POST',
        body: formData,
        headers: { Accept: 'application/json' },
      });

      const result = await parseActionResult(response);

      const isSuccess =
        response.ok &&
        (result?.type === 'success' || result?.type === 'redirect' || result?.data?.success || result?.success);
      const errorMessage = result?.data?.error || result?.error;
      const preview = result?.data?.preview ?? result?.preview;

      if (isSuccess && preview) {
        previewData = preview;
        previewSelectionKey = preview.ok ? selectionKey : null;
      } else if (isSuccess) {
        const detail = 'Preview response missing data.';
        previewError = detail;
        alertStore.add('error', detail);
      } else {
        const detail = errorMessage || `HTTP ${response.status}`;
        previewError = detail;
        alertStore.add('error', `Preview failed: ${detail}`);
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Preview request failed.';
      previewError = detail;
      alertStore.add('error', detail);
    } finally {
      previewing = false;
    }
  }

  async function handleExportConfirm() {
    if (!previewData?.ok) return;
    if (previewSelectionMismatch || previewMessageMismatch) {
      alertStore.add('warning', 'Preview is out of date. Preview again before exporting.');
      return;
    }

    committing = true;
    try {
      const opIds = collectOpIds();
      const filePaths = collectFilePaths();

      const formData = new FormData();
      for (const opId of opIds) {
        formData.append('opIds', String(opId));
      }
      for (const fp of filePaths) {
        formData.append('filePaths', fp);
      }
      formData.append('message', commitMessage.trim());
      if (previewData?.exportedAt) {
        formData.append('exportedAt', previewData.exportedAt);
      }

      const response = await fetch('?/commit', {
        method: 'POST',
        body: formData,
        headers: { Accept: 'application/json' },
      });

      const result = await parseActionResult(response);

      const isSuccess =
        response.ok && (result?.type === 'success' || result?.type === 'redirect' || result?.data?.success);
      const errorMessage = result?.data?.error || result?.error;

      if (isSuccess) {
        const droppedCount = result?.data?.dropped ?? opIds.length;
        const fileCount = result?.data?.fileCount ?? filePaths.length;
        const filename = result?.data?.filename;
        const parts: string[] = [];
        if (droppedCount > 0) {
          const noun = droppedCount === 1 ? 'op' : 'ops';
          parts.push(`${droppedCount} ${noun}`);
        }
        if (fileCount > 0) {
          const noun = fileCount === 1 ? 'file' : 'files';
          parts.push(`${fileCount} ${noun}`);
        }
        const summary = parts.length > 0 ? parts.join(' + ') : 'changes';
        const label = filename ? ` (${filename})` : '';
        alertStore.add('success', `Exported and pushed ${summary}${label}`);
        await fetchChanges();
        commitMessage = '';
        primarySelected = new Set();
        showPreviewModal = false;
        previewData = null;
        previewSelectionKey = null;
      } else {
        const detail = errorMessage || `HTTP ${response.status}`;
        alertStore.add('error', `Export failed: ${detail}`);
      }
    } finally {
      committing = false;
    }
  }

  function handlePreviewCancel() {
    showPreviewModal = false;
    previewError = null;
    previewData = null;
    previewSelectionKey = null;
  }

  function requestDrop() {
    if (!primaryKeys.length) {
      alertStore.add('warning', 'Select at least one change to drop.');
      return;
    }
    showDropModal = true;
  }

  async function handleDropConfirm() {
    if (!primaryKeys.length) return;
    dropping = true;
    try {
      const dropKeys = buildDropKeys();
      const opIds = new Set<number>();
      for (const key of dropKeys) {
        const change = changeByKey.get(key);
        if (!change) continue;
        for (const op of change.ops) {
          opIds.add(op.id);
        }
      }

      const formData = new FormData();
      for (const opId of opIds) {
        formData.append('opIds', String(opId));
      }

      const response = await fetch('?/drop', {
        method: 'POST',
        body: formData,
        headers: { Accept: 'application/json' },
      });

      const result = await parseActionResult(response);

      const isSuccess =
        response.ok && (result?.type === 'success' || result?.type === 'redirect' || result?.data?.success);
      const droppedCount =
        typeof result?.data?.dropped === 'number'
          ? result.data.dropped
          : typeof result?.dropped === 'number'
            ? result.dropped
            : opIds.size;
      const errorMessage = result?.data?.error || result?.error;

      if (isSuccess) {
        alertStore.add('success', `Dropped ${droppedCount} ops`);
        await fetchChanges();
      } else {
        const detail = errorMessage || `HTTP ${response.status}`;
        alertStore.add('error', `Drop failed: ${detail}`);
      }
    } finally {
      dropping = false;
      showDropModal = false;
    }
  }

  function handleDropCancel() {
    showDropModal = false;
  }

  async function handlePull() {
    pulling = true;
    try {
      const response = await fetch('?/pull', {
        method: 'POST',
        body: new FormData(),
        headers: { Accept: 'application/json' },
      });

      const result = await parseActionResult(response);
      const isSuccess = result?.type === 'success' || result?.type === 'redirect' || result?.data?.success;
      const errorMsg = result?.data?.error || result?.error;
      const alreadyRunning = result?.data?.alreadyRunning || result?.alreadyRunning;
      const queued = result?.data?.queued || result?.queued;
      const queuedJobId = result?.data?.job?.id ?? result?.job?.id;

      if (isSuccess && !errorMsg) {
        incomingPreview = null;
        previewStale = false;
        if (alreadyRunning) {
          alertStore.add('info', 'Sync already running in background');
        } else if (queued) {
          alertStore.add('info', `Sync queued${queuedJobId ? ` (job #${queuedJobId})` : ''}`);
        } else {
          alertStore.add('success', 'Sync requested');
        }
      } else {
        alertStore.add('error', `Pull failed: ${errorMsg || 'Unknown error'}`);
      }

      resetIncomingPreview();
      await fetchChanges();
    } finally {
      pulling = false;
    }
  }

  function resetIncomingPreview() {
    previewGeneration++;
    incomingPreview = null;
    previewStale = false;
    previewLoading = false;
  }

  async function handlePreviewIncoming() {
    const generation = ++previewGeneration;
    previewLoading = true;
    previewStale = false;
    try {
      const response = await fetch(`/api/v1/pcd/${data.database.id}/incoming/preview`, {
        headers: { Accept: 'application/json' },
      });

      let body: { error?: string; code?: string } | null = null;
      if (response.ok) {
        body = await response.json();
      } else {
        try {
          body = await response.json();
        } catch {
          body = null;
        }
      }

      if (generation !== previewGeneration) {
        return;
      }

      if (response.ok) {
        incomingPreview = body as IncomingPreview;
        return;
      }

      const code = body?.code;
      const detail = body?.error || `HTTP ${response.status}`;
      incomingPreview = null;

      if (response.status === 409 && code === 'preview_stale') {
        previewStale = true;
        alertStore.add('warning', 'Incoming preview was stale. Retry to get a current preview.');
      } else if (response.status === 409 && code === 'sync_in_progress') {
        alertStore.add('warning', 'A sync is already running. Try the preview again once it finishes.');
      } else if (response.status === 502 && code === 'incoming_unavailable') {
        alertStore.add('error', "Upstream content can't be previewed (it may fail to apply on pull).");
      } else if (response.status === 502 && code === 'fetch_failed') {
        alertStore.add('error', "Couldn't fetch from the remote.");
      } else {
        alertStore.add('error', `Preview failed: ${detail}`);
      }
    } catch (error) {
      if (generation === previewGeneration) {
        incomingPreview = null;
        alertStore.add('error', `Preview failed: ${error instanceof Error ? error.message : 'Network error'}`);
      }
    } finally {
      if (generation === previewGeneration) {
        previewLoading = false;
      }
    }
  }

  async function handleRepair() {
    repairing = true;
    try {
      const response = await fetch('?/repairExportBatches', {
        method: 'POST',
        body: new FormData(),
        headers: { Accept: 'application/json' },
      });

      const result = await parseActionResult(response);
      const isSuccess = result?.type === 'success' || result?.type === 'redirect' || result?.data?.success;
      const message = result?.data?.message || result?.message;
      const errorMsg = result?.data?.error || result?.error;

      if (isSuccess && !errorMsg) {
        alertStore.add('success', message || 'Repair complete');
      } else {
        alertStore.add('error', `Repair failed: ${errorMsg || 'Unknown error'}`);
      }
    } finally {
      repairing = false;
    }
  }
</script>

<svelte:head>
  <title>Changes - {data.database.name} - Praxrr</title>
</svelte:head>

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
    <StatusCard {status} {repoInfo} {branches} database={data.database} onSync={handlePull} />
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
        <FetchErrorNotice {fetchError} databaseId={data.database.id} />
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
          {:else if data.database.auto_pull}
            Up to date — updates are pulled automatically
          {:else}
            Up to date
          {/if}
        </p>
      </div>
    {:else}
      <IncomingCommitsTable commits={incomingChanges.commits} repositoryUrl={data.database.repository_url} />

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
                  disabled={hasIncomingChanges}
                  class="h-full w-full bg-transparent font-mono text-sm text-neutral-700 placeholder-neutral-400 outline-none disabled:cursor-not-allowed dark:text-neutral-300 dark:placeholder-neutral-500"
                />
              </div>
            </div>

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
