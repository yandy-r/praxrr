<script lang="ts">
  import { onDestroy } from 'svelte';
  import { get } from 'svelte/store';
  import { afterNavigate } from '$app/navigation';
  import { alertStore } from '#alerts/store.ts';
  import { eventsStore } from '#stores/events.ts';
  import type { LiveJobFinishedEvent } from '#shared/events/types.ts';
  import type { PageData } from './$types';
  import type { GitStatus, RepoInfo, IncomingChanges } from '#utils/git/types.ts';
  import type { DraftEntityChange } from './components/types';
  import type { components } from '#api/v1.d.ts';
  import type { GitFetchFailure } from '#utils/git/errors.ts';
  import {
    buildChangeSelectionKey,
    buildGroupMap,
    buildDependencyMap,
    buildAutoSelectedKeys,
    formatEntity,
    collectOpIds as collectSelectedOpIds,
    collectFilePaths as collectSelectedFilePaths,
    collectDroppedOpIds,
    getSelectableGroupKeys,
    expandSelection as expandChangeSelection,
    buildDropKeys,
  } from './components/changesHelpers';
  import type { ExportPreview } from './components/exportTypes';
  import {
    parseActionResult,
    requestExportPreview,
    requestExport,
    requestDropChanges,
    reportExportRepair,
    requestPullResult,
    requestGeneratedCommitMessage,
  } from './components/changesRequests';
  import { PullJobWatcher, classifyPullJobOutcome } from './components/pullJobWatcher';
  import ChangesDisplay from './components/ChangesDisplay.svelte';

  type IncomingPreview = components['schemas']['IncomingPreview'];

  export let data: PageData;
  let loading = true;
  let pulling = false;
  let status: GitStatus | null = null;
  let incomingChanges: IncomingChanges | null = null;
  let fetchError: GitFetchFailure | null = null;
  let draftChanges: DraftEntityChange[] = [];
  let untrackedOverflow = 0;
  let branches: string[] = [];
  let repoInfo: RepoInfo | null = null;
  let primarySelected = new Set<string>();
  let selected = new Set<string>();
  let commitMessage = '';
  let committing = false;
  let generating = false;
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
  let pullWatcher: PullJobWatcher | null = null;

  $: isDeveloper = data.isDeveloper;
  $: aiEnabled = data.aiEnabled;
  $: hasIncomingChanges = incomingChanges?.hasUpdates ?? false;
  $: selectableChanges = draftChanges.filter((change) => !change.generated);
  $: selectableKeys = selectableChanges.map((change) => change.key);
  $: selectedPrimaryCount = selectableKeys.filter((key) => primarySelected.has(key)).length;
  $: selectedCount = Array.from(selected).length;
  $: allSelected = selectableKeys.length > 0 && selectedPrimaryCount === selectableKeys.length;
  $: primaryKeys = Array.from(primarySelected);
  $: selectedKeys = Array.from(selected);
  $: selectedChanges = draftChanges.filter((change) => selected.has(change.key));
  // Derive from `selectedChanges` directly so Svelte tracks it as a dependency (YAN-502).
  $: selectedOpIds = collectSelectedOpIds(selectedChanges);
  $: selectedFilePaths = collectSelectedFilePaths(selectedChanges);
  $: selectionKey = buildChangeSelectionKey(selectedOpIds, selectedFilePaths);
  $: previewSelectionMismatch = !!previewData?.ok && !!previewSelectionKey && selectionKey !== previewSelectionKey;
  $: previewMessageMismatch =
    !!previewData?.ok && !!previewData?.commitMessage && commitMessage.trim() !== previewData.commitMessage;
  $: previewConfirmDisabled =
    previewing || committing || !previewData?.ok || previewSelectionMismatch || previewMessageMismatch;
  $: previewOpCount = previewData?.opCount ?? previewData?.opIds?.length ?? 0;
  $: selectedOpCount = selectedOpIds.length;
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
        untrackedOverflow = result.untrackedOverflow ?? 0;
        branches = result.branches;
        repoInfo = result.repoInfo;
      }
    } finally {
      loading = false;
    }
  }

  afterNavigate(() => {
    stopPullWatch();
    resetIncomingPreview();
    fetchChanges();
  });

  onDestroy(stopPullWatch);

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

    const groupKeys = getSelectableGroupKeys(change, groupMap, changeByKey);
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
    return collectSelectedOpIds(selectedChanges);
  }

  function collectFilePaths(): string[] {
    return collectSelectedFilePaths(selectedChanges);
  }

  function expandSelection(keys: Set<string>): Set<string> {
    return expandChangeSelection(keys, changeByKey, groupMap, dependencyMap);
  }

  async function handleGenerateMessage() {
    if (generating) return;
    if (hasIncomingChanges) {
      alertStore.add('warning', 'Pull incoming changes before generating a commit message.');
      return;
    }
    if (selectedChanges.length === 0) {
      alertStore.add('warning', 'Select at least one change to generate a commit message.');
      return;
    }

    generating = true;
    const requestDatabaseId = data.database.id;
    const requestSelectionKey = selectionKey;
    const requestMessage = commitMessage;
    try {
      const generated = await requestGeneratedCommitMessage(requestDatabaseId, collectOpIds(), collectFilePaths());
      // Drop a result for a selection, database, or message that changed while the request was in flight.
      if (data.database.id !== requestDatabaseId || selectionKey !== requestSelectionKey) {
        alertStore.add('info', 'Selection changed while generating; commit message was not replaced.');
      } else if (commitMessage !== requestMessage) {
        alertStore.add('info', 'Commit message was edited while generating; your edit was kept.');
      } else {
        commitMessage = generated;
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Request failed';
      alertStore.add('error', `Commit message generation failed: ${detail}`);
    } finally {
      generating = false;
    }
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
      const response = await requestExportPreview(opIds, filePaths, commitMessage);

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
      const response = await requestExport(opIds, filePaths, commitMessage, previewData?.exportedAt);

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
      const dropKeys = buildDropKeys(primaryKeys, changeByKey, groupMap);
      const opIds = collectDroppedOpIds(dropKeys, changeByKey);
      const response = await requestDropChanges(opIds);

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

  function stopPullWatch() {
    pullWatcher?.dispose();
    pullWatcher = null;
  }

  async function handlePull() {
    pulling = true;
    stopPullWatch();
    const databaseId = data.database.id;
    // Listen before the request so a run that finishes before the action responds is not missed.
    const watcher = new PullJobWatcher(
      (fn) => eventsStore.on('job.finished', fn),
      databaseId,
      (fn) => eventsStore.onResync(fn)
    );
    pullWatcher = watcher;
    let tracking = false;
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
      const requestedAt = result?.data?.requestedAt ?? null;
      const jobId = Number(queuedJobId);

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
        // A stopped stream (auth stop, session expiry) delivers no events, so refresh right away instead.
        const liveEvents = get(eventsStore.status) !== 'stopped';
        if (liveEvents && Number.isSafeInteger(jobId) && jobId > 0 && pullWatcher === watcher) {
          // The Incoming list refreshes when this job finishes (YAN-1688), not before it runs.
          tracking = true;
          watcher.track(jobId, (e) => void handlePullFinished(watcher, databaseId, e), {
            requestedAt,
            onResync: () => void handlePullResync(databaseId),
          });
        }
      } else {
        alertStore.add('error', `Pull failed: ${errorMsg || 'Unknown error'}`);
      }

      resetIncomingPreview();
      if (!tracking) await fetchChanges();
    } finally {
      if (!tracking) {
        watcher.dispose();
        if (pullWatcher === watcher) pullWatcher = null;
      }
      pulling = false;
    }
  }

  /** A resync may have dropped the job's finish event, so reload the list without waiting for it. */
  async function handlePullResync(databaseId: number) {
    if (databaseId !== data.database.id) return;
    await fetchChanges();
  }

  async function handlePullFinished(watcher: PullJobWatcher, databaseId: number, e: LiveJobFinishedEvent) {
    if (pullWatcher === watcher) pullWatcher = null;
    if (databaseId !== data.database.id) return;

    const outcome = classifyPullJobOutcome(e);
    if (outcome === 'success') {
      await fetchChanges();
      return;
    }
    if (outcome === 'failure') {
      // Leave the Incoming list as it was and surface the run's safe error copy.
      const run = await requestPullResult(e.jobId, e.runId);
      const detail = run?.error ?? 'Sync job failed';
      const recovery = run?.recovery ? ` ${run.recovery}` : '';
      alertStore.add('error', `Pull failed: ${detail}${recovery}`, 0);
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
      reportExportRepair(result);
    } finally {
      repairing = false;
    }
  }
</script>

<svelte:head>
  <title>Changes - {data.database.name} - Praxrr</title>
</svelte:head>

<ChangesDisplay
  database={data.database}
  {loading}
  {status}
  {repoInfo}
  {branches}
  {incomingChanges}
  {previewLoading}
  {pulling}
  {fetchError}
  {incomingPreview}
  {previewStale}
  {isDeveloper}
  {allSelected}
  {selectableKeys}
  bind:commitMessage
  {aiEnabled}
  {generating}
  {handleGenerateMessage}
  {hasIncomingChanges}
  {previewing}
  {committing}
  {dropping}
  {repairing}
  {draftChanges}
  {untrackedOverflow}
  {selected}
  {autoSelectedKeys}
  {showDropModal}
  {primaryKeys}
  {showPreviewModal}
  {previewConfirmDisabled}
  {previewError}
  {previewData}
  {previewOpCount}
  {selectedOpCount}
  {previewSelectionMismatch}
  {previewMessageMismatch}
  {handlePull}
  {handlePreviewIncoming}
  {toggleAll}
  {handlePreview}
  {requestDrop}
  {handleRepair}
  {toggleRow}
  {handleDropConfirm}
  {handleDropCancel}
  {handleExportConfirm}
  {handlePreviewCancel}
/>
