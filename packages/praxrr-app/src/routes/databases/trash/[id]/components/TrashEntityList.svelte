<script lang="ts" generics="T extends TrashEntityRow">
  import ActionsBar from '#ui/actions/ActionsBar.svelte';
  import SearchAction from '#ui/actions/SearchAction.svelte';
  import SourceFilterAction from '#ui/actions/SourceFilterAction.svelte';
  import Table from '#ui/table/Table.svelte';
  import { createSearchStore } from '#lib/client/stores/search.ts';
  import type { Column, SortState } from '#ui/table/types.ts';
  import { browser } from '$app/env';
  import { page } from '#stores/page.ts';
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
  import {
    buildTrashEntityColumns,
    buildTrashListNextUrl,
    filterTrashEntitiesByQuery,
    getAllowedSortKeys,
    getTrashEntityRowHref,
    getTrashListEmptyMessage,
    getTrashSourceFilterStorageKey,
    parseTrashListUrlState,
    type TrashEntityRow,
    type TrashEntitySection,
    type TrashSourceContext,
    type TrashSourceSummary,
  } from './trashEntityList.ts';

  export let section: TrashEntitySection;
  export let source: TrashSourceSummary;
  export let sourceContext: TrashSourceContext;
  export let items: T[] = [];
  export let skippedEntityCount = 0;
  /** Route-specific columns rendered after the shared Source (optional) and Name columns. */
  export let extraColumns: Column<T>[] = [];

  let selectedSourceKeys: SourceFilterSelection = [];
  let initializedSourceFilterKey = '';
  let sourceFilterStorageKey = '';

  const search = createSearchStore();
  const debouncedQuery = search.debouncedQuery;
  let initializedFromUrl = false;
  let initialSort: SortState | null = null;
  let sortState: SortState | null = null;

  $: availableSources = sourceContext.availableSources;
  $: sourceFilterDisabledReason = sourceContext.filterDisabledReason;
  $: sourceFilterStorageKey = getTrashSourceFilterStorageKey(section.storagePrefix, source.id);

  $: if (initializedSourceFilterKey !== sourceFilterStorageKey) {
    initializedSourceFilterKey = sourceFilterStorageKey;
    selectedSourceKeys = loadSourceSelection(
      sourceFilterStorageKey,
      availableSources,
      sourceContext.defaultSourceKey,
      true
    );
  }

  $: {
    const normalized = normalizeSourceSelection(
      selectedSourceKeys,
      availableSources,
      sourceContext.defaultSourceKey,
      true
    );
    if (!sameSelection(normalized, selectedSourceKeys)) {
      selectedSourceKeys = normalized;
    }
  }

  $: if (browser && initializedSourceFilterKey === sourceFilterStorageKey) {
    localStorage.setItem(sourceFilterStorageKey, JSON.stringify(selectedSourceKeys));
  }

  $: fallbackSourceKey = toSourceFilterKey({
    type: 'trash',
    id: source.id,
  });
  $: filteredByQuery = filterTrashEntitiesByQuery(items, $debouncedQuery);
  $: sourceFiltered = filterBySourceSelection(filteredByQuery, selectedSourceKeys, fallbackSourceKey);
  $: sourceFilterActive = isSourceFilterActive(selectedSourceKeys, availableSources);
  $: hasSearchQuery = $debouncedQuery.trim().length > 0;
  $: showSourceClearAction = sourceFilterActive && availableSources.length > 1;
  $: emptyMessage = getTrashListEmptyMessage(section.noun, sourceFilterActive, hasSearchQuery);
  $: columns = buildTrashEntityColumns(extraColumns, sourceContext.showAllSourcesTab);
  $: allowedSortKeys = getAllowedSortKeys(extraColumns);

  $: if (!initializedFromUrl) {
    const parsed = parseTrashListUrlState($page.url.searchParams, allowedSortKeys);
    if (parsed.query.length > 0) {
      search.setQuery(parsed.query);
    }

    initialSort = parsed.sort;
    sortState = initialSort;
    initializedFromUrl = true;
  }

  $: if (browser && initializedFromUrl) {
    const next = buildTrashListNextUrl(window.location.href, $debouncedQuery, sortState);
    if (next !== null) {
      window.history.replaceState(window.history.state, '', next);
    }
  }

  function handleSortChange(nextSort: SortState | null): void {
    sortState = nextSort;
  }

  function clearSourceFilters(): void {
    selectedSourceKeys = allSourceKeys(availableSources);
  }

  function getRowHref(row: T): string | null {
    return getTrashEntityRowHref(section.slug, row, source.id);
  }
</script>

<svelte:head>
  <title>{section.title} - {source?.name ?? 'TRaSH Source'} - Praxrr</title>
</svelte:head>

<div class="mt-6 space-y-4">
  <ActionsBar>
    <SearchAction searchStore={search} placeholder="Search {section.noun}..." responsive />
    <div title={sourceFilterDisabledReason ?? undefined}>
      <SourceFilterAction
        sources={availableSources}
        bind:selectedKeys={selectedSourceKeys}
        disabled={Boolean(sourceFilterDisabledReason)}
        ariaLabel="Filter {section.noun} by source"
        responsive
      />
    </div>
  </ActionsBar>

  {#if skippedEntityCount > 0}
    <div
      class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-900 dark:text-amber-200"
    >
      {skippedEntityCount} malformed row(s) were skipped because cached TRaSH data could not be parsed.
    </div>
  {/if}

  {#if items.length === 0}
    <div
      class="rounded-lg border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-900"
    >
      <p class="text-neutral-600 dark:text-neutral-400">No {section.noun} cached. Try syncing sources.</p>
    </div>
  {:else if sourceFiltered.length === 0}
    <div
      class="rounded-lg border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-900"
    >
      <p class="text-neutral-600 dark:text-neutral-400">{emptyMessage}</p>
      {#if showSourceClearAction}
        <button
          type="button"
          class="text-accent-700 hover:text-accent-600 dark:text-accent-300 dark:hover:text-accent-200 mt-3 text-sm font-medium transition-colors"
          on:click={clearSourceFilters}
        >
          Clear source filters
        </button>
      {/if}
    </div>
  {:else}
    <Table
      {columns}
      data={sourceFiltered}
      rowHref={getRowHref}
      rowLabel={(row) => row.name}
      {emptyMessage}
      responsive
      {initialSort}
      onSortChange={handleSortChange}
    />
  {/if}
</div>
