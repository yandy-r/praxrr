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
    requestPull,
    requestRepairExportBatches,
    requestIncomingPreview,
  } from './components/changesRequests';
  import {
    checkGenerateReady,
    checkExportReady,
    toggleGroupKeys,
    reportAutoSelected,
    interpretPreviewResult,
    isActionSuccess,
    formatExportSuccess,
    resolveDroppedCount,
    interpretPullResult,
    reportPullRequested,
    reportPullRunFailure,
    reportIncomingPreviewFailure,
    acceptGeneratedMessage,
    reportPreviewFailure,
    reportActionFailure,
  } from './components/changesOutcomes';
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
    const { newSelected, isSelected } = toggleGroupKeys(primarySelected, groupKeys);

    if (!isSelected) {
      const expanded = expandSelection(newSelected);
      reportAutoSelected(expanded, selected, groupKeys, changeByKey);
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
    if (!checkGenerateReady(hasIncomingChanges, selectedChanges.length)) return;

    generating = true;
    const requestDatabaseId = data.database.id;
    const requestSelectionKey = selectionKey;
    const requestMessage = commitMessage;
    try {
      const generated = await requestGeneratedCommitMessage(requestDatabaseId, collectOpIds(), collectFilePaths());
      // Drop a result for a selection, database, or message that changed while the request was in flight.
      const selectionChanged = data.database.id !== requestDatabaseId || selectionKey !== requestSelectionKey;
      if (acceptGeneratedMessage(selectionChanged, commitMessage !== requestMessage)) commitMessage = generated;
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Request failed';
      alertStore.add('error', `Commit message generation failed: ${detail}`);
    } finally {
      generating = false;
    }
  }

  async function handlePreview() {
    if (!checkExportReady(hasIncomingChanges, selectedChanges.length, commitMessage)) return;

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
      const { isSuccess, errorMessage, preview } = interpretPreviewResult(response, result);

      if (isSuccess && preview) {
        previewData = preview;
        previewSelectionKey = preview.ok ? selectionKey : null;
      } else {
        reportPreviewFailure(!!isSuccess, errorMessage, response.status, (detail) => (previewError = detail));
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
      const isSuccess = isActionSuccess(response, result);
      const errorMessage = result?.data?.error || result?.error;

      if (isSuccess) {
        alertStore.add('success', formatExportSuccess(result, opIds, filePaths));
        await fetchChanges();
        commitMessage = '';
        primarySelected = new Set();
        showPreviewModal = false;
        previewData = null;
        previewSelectionKey = null;
      } else {
        reportActionFailure('Export', errorMessage, response.status);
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
      const isSuccess = isActionSuccess(response, result);
      const droppedCount = resolveDroppedCount(result, opIds.size);
      const errorMessage = result?.data?.error || result?.error;

      if (isSuccess) {
        alertStore.add('success', `Dropped ${droppedCount} ops`);
        await fetchChanges();
      } else {
        reportActionFailure('Drop', errorMessage, response.status);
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
      const response = await requestPull();
      const result = await parseActionResult(response);
      const { isSuccess, errorMsg, alreadyRunning, queued, queuedJobId, requestedAt } = interpretPullResult(result);
      const jobId = Number(queuedJobId);

      if (isSuccess && !errorMsg) {
        incomingPreview = null;
        previewStale = false;
        reportPullRequested(alreadyRunning, queued, queuedJobId);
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
      reportPullRunFailure(run);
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
      const { response, body } = await requestIncomingPreview(data.database.id);

      if (generation !== previewGeneration) {
        return;
      }

      if (response.ok) {
        incomingPreview = body as IncomingPreview;
        return;
      }

      incomingPreview = null;
      reportIncomingPreviewFailure(response.status, body, () => (previewStale = true));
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
      const response = await requestRepairExportBatches();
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
