<script lang="ts" generics="T extends ListRow">
  import { Plus } from 'lucide-svelte';
  import { browser } from '$app/env';
  import { goto } from '$app/navigation';
  import { resolve } from '$app/paths';
  import { alertStore } from '#alerts/store.ts';
  import { downloadBundle } from '#lib/client/bundles/api.ts';
  import { createDataPageStore } from '#lib/client/stores/dataPage.ts';
  import {
    countLocallyModified,
    filterLocallyModified,
    loadLocalOnly,
    saveLocalOnly,
  } from '#lib/client/utils/locallyModified.ts';
  import {
    allSourceKeys,
    filterBySourceSelection,
    isSourceFilterActive,
    loadSourceSelection,
    normalizeSourceSelection,
    sameSelection,
    toSourceFilterKey,
    type SourceFilterSelection,
  } from '#lib/client/utils/sourceFilter.ts';
  import type { ArrAppType } from '#shared/arr/capabilities.ts';
  import type { EntityType } from '#shared/pcd/portable.ts';
  import ActionButton from '#ui/actions/ActionButton.svelte';
  import ActionsBar from '#ui/actions/ActionsBar.svelte';
  import LocalOnlyFilterAction from '#ui/actions/LocalOnlyFilterAction.svelte';
  import SearchAction from '#ui/actions/SearchAction.svelte';
  import SourceFilterAction from '#ui/actions/SourceFilterAction.svelte';
  import ViewToggle from '#ui/actions/ViewToggle.svelte';
  import CopyToDatabaseModal from '#ui/bundles/CopyToDatabaseModal.svelte';
  import PageTitle from '#ui/meta/PageTitle.svelte';
  import CloneModal from '#ui/modal/CloneModal.svelte';
  import CardView from './CardView.svelte';
  import TableView from './TableView.svelte';
  import {
    isEditableRow,
    type ListDatabase,
    type ListRow,
    type ListSourceContext,
    type ListTag,
    type TagColumn,
  } from './rows.ts';
  import { resolveRowActionTarget, type ListSection, type RowActionDetail } from './sections.ts';

  export let section: ListSection;
  export let configs: T[];
  export let currentDatabase: ListDatabase;
  export let canWriteToBase: boolean;
  /** Omit for sections that only list the current database; hides the source filter and badges. */
  export let sourceContext: ListSourceContext | null = null;
  /** Section-specific table columns, after Name, Source and Type. */
  export let columns: TagColumn<T>[] = [];
  /** Section-specific chips on each card. */
  export let cardTags: (row: T) => ListTag[] = () => [];
  /** Section-specific chips in the table's Type column. */
  export let typeTags: (row: T) => ListTag[] = () => [];
  /** Show the Arr app name as a badge beside its logo. */
  export let showAppBadge = false;

  // Row actions

  let cloneModalOpen = false;
  let copyModalOpen = false;
  let actionSourceName = '';
  let actionEntityType: EntityType = section.entityTypes.radarr;
  let actionArrType: ArrAppType | null = null;

  $: cloneExistingNames = actionArrType
    ? configs
        .filter((row) => isEditableRow(row, currentDatabase.id) && row.arr_type === actionArrType)
        .map((row) => row.name)
    : [];

  function getActionTarget(detail: RowActionDetail) {
    const target = resolveRowActionTarget(section, detail);
    if (!target.ok) {
      alertStore.add('error', target.error);
      return null;
    }
    return target;
  }

  function selectActionSource(detail: RowActionDetail): boolean {
    const target = getActionTarget(detail);
    if (!target) return false;

    actionSourceName = target.name;
    actionEntityType = target.entityType;
    actionArrType = target.arrType;
    return true;
  }

  function handleClone(event: CustomEvent<RowActionDetail>) {
    if (selectActionSource(event.detail)) cloneModalOpen = true;
  }

  function handleCopy(event: CustomEvent<RowActionDetail>) {
    if (selectActionSource(event.detail)) copyModalOpen = true;
  }

  async function handleExport(event: CustomEvent<RowActionDetail>) {
    const target = getActionTarget(event.detail);
    if (!target) return;

    try {
      await downloadBundle(currentDatabase.id, target.entityType, target.name);
      alertStore.add('success', 'Bundle downloaded');
    } catch (error) {
      alertStore.add('error', error instanceof Error ? error.message : 'Export failed');
    }
  }

  async function handleClipboard(event: CustomEvent<RowActionDetail>) {
    const target = getActionTarget(event.detail);
    if (!target) return;

    try {
      const params = new URLSearchParams({
        databaseId: String(currentDatabase.id),
        entityType: target.entityType,
        name: target.name,
      });
      const res = await fetch(`/api/v1/pcd/export?${params}`);
      const json = await res.json();
      if (!res.ok) {
        alertStore.add('error', json.error || 'Export failed');
        return;
      }
      await navigator.clipboard.writeText(JSON.stringify(json, null, 2));
      alertStore.add('success', `Copied "${target.name}" to clipboard`);
    } catch {
      alertStore.add('error', 'Export failed');
    }
  }

  // Search and view mode

  const { search, view, filtered, setItems } = createDataPageStore(configs, {
    storageKey: section.storage.view,
    searchKeys: section.searchKeys,
    searchKey: `${section.storage.searchPrefix}:${currentDatabase.id}`,
  });

  $: setItems(configs);

  // Source filter

  let selectedSourceKeys: SourceFilterSelection = [];
  let initializedSourceFilterKey = '';

  $: availableSources = sourceContext?.availableSources ?? [];
  $: defaultSourceKey = sourceContext?.defaultSourceKey ?? '';
  $: sourceFilterStorageKey = `${section.storage.sourceFilterPrefix}:${currentDatabase.id}`;

  $: if (initializedSourceFilterKey !== sourceFilterStorageKey) {
    initializedSourceFilterKey = sourceFilterStorageKey;
    selectedSourceKeys = loadSourceSelection(sourceFilterStorageKey, availableSources, defaultSourceKey, true);
  }

  $: {
    const normalized = normalizeSourceSelection(selectedSourceKeys, availableSources, defaultSourceKey, true);
    if (!sameSelection(normalized, selectedSourceKeys)) {
      selectedSourceKeys = normalized;
    }
  }

  $: if (browser && sourceContext && initializedSourceFilterKey === sourceFilterStorageKey) {
    localStorage.setItem(sourceFilterStorageKey, JSON.stringify(selectedSourceKeys));
  }

  function clearSourceFilters() {
    selectedSourceKeys = allSourceKeys(availableSources);
  }

  // Local-only filter

  let localOnly = false;
  let initializedLocalOnlyKey = '';

  $: localOnlyStorageKey = `${section.storage.localOnlyPrefix}:${currentDatabase.id}`;
  $: if (initializedLocalOnlyKey !== localOnlyStorageKey) {
    initializedLocalOnlyKey = localOnlyStorageKey;
    localOnly = loadLocalOnly(localOnlyStorageKey);
  }

  function toggleLocalOnly() {
    localOnly = !localOnly;
    saveLocalOnly(localOnlyStorageKey, localOnly);
  }

  // Visible rows

  $: visibleConfigs = filterLocallyModified(
    filterBySourceSelection($filtered, selectedSourceKeys, toSourceFilterKey({ type: 'pcd', id: currentDatabase.id })),
    localOnly
  );
  $: sourceFilterActive = isSourceFilterActive(selectedSourceKeys, availableSources);
  $: emptyMessage = getEmptyMessage(localOnly, sourceFilterActive, $search.query.trim().length > 0);

  function getEmptyMessage(onlyLocal: boolean, sourcesFiltered: boolean, hasQuery: boolean): string {
    if (onlyLocal) {
      return `No locally modified ${section.configNoun}s match your ${sourceContext ? 'filters' : 'search'}`;
    }
    if (!sourcesFiltered) return `No ${section.configNoun}s match your search`;
    return `No ${section.configNoun}s match your ${hasQuery ? 'search and selected sources' : 'selected sources'}`;
  }
</script>

<PageTitle parts={[section.title, currentDatabase.name]} />

<ActionsBar>
  <SearchAction searchStore={search} placeholder="Search {section.searchNoun}..." responsive />
  <LocalOnlyFilterAction active={localOnly} count={countLocallyModified(configs)} on:toggle={toggleLocalOnly} />
  {#if sourceContext}
    <div title={sourceContext.filterDisabledReason ?? undefined}>
      <SourceFilterAction
        sources={availableSources}
        bind:selectedKeys={selectedSourceKeys}
        disabled={Boolean(sourceContext.filterDisabledReason)}
        ariaLabel="Filter {section.searchNoun} by source"
        responsive
      />
    </div>
  {/if}
  <ActionButton
    icon={Plus}
    label="Add {section.configNoun}"
    on:click={() =>
      goto(
        resolve(`/media-management/[databaseId]/${section.slug}/new`, { databaseId: currentDatabase.id.toString() })
      )}
  />
  <ViewToggle bind:value={$view} />
</ActionsBar>

<div class="mt-6">
  <!-- Section-specific notice above the list -->
  <slot />

  {#if configs.length === 0}
    <div
      class="rounded-lg border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-900"
    >
      <p class="text-neutral-600 dark:text-neutral-400">
        No {section.configNoun}s found for {currentDatabase.name}
      </p>
    </div>
  {:else if visibleConfigs.length === 0}
    <div
      class="rounded-lg border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-900"
    >
      <p class="text-neutral-600 dark:text-neutral-400">{emptyMessage}</p>
      {#if sourceFilterActive && availableSources.length > 1}
        <button
          type="button"
          class="text-accent-700 hover:text-accent-600 dark:text-accent-300 dark:hover:text-accent-200 mt-3 text-sm font-medium transition-colors"
          on:click={clearSourceFilters}
        >
          Clear source filters
        </button>
      {/if}
    </div>
  {:else if $view === 'table'}
    <TableView
      {section}
      configs={visibleConfigs}
      {currentDatabase}
      sources={availableSources}
      showSourceBadges={sourceContext?.showAllSourcesTab ?? false}
      {columns}
      {showAppBadge}
      {typeTags}
      on:clone={handleClone}
      on:copy={handleCopy}
      on:clipboard={handleClipboard}
      on:export={handleExport}
    />
  {:else}
    <CardView
      {section}
      configs={visibleConfigs}
      {currentDatabase}
      sources={availableSources}
      showSourceBadges={sourceContext?.showAllSourcesTab ?? false}
      {showAppBadge}
      {cardTags}
      on:clone={handleClone}
      on:copy={handleCopy}
      on:clipboard={handleClipboard}
      on:export={handleExport}
    />
  {/if}
</div>

<CloneModal
  bind:open={cloneModalOpen}
  databaseId={currentDatabase.id}
  entityType={actionEntityType}
  sourceName={actionSourceName}
  existingNames={cloneExistingNames}
  {canWriteToBase}
/>

<CopyToDatabaseModal
  bind:open={copyModalOpen}
  databaseId={currentDatabase.id}
  entityType={actionEntityType}
  sourceName={actionSourceName}
/>
