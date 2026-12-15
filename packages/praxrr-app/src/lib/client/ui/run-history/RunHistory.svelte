<script lang="ts" generics="T extends RunLog">
  import { AlertTriangle, X, Calendar, CircleDot, Check } from 'lucide-svelte';
  import type { Readable } from 'svelte/store';
  import { createSearchStore, getPersistentSearchStore, type SearchStore } from '#lib/client/stores/search.ts';
  import { page } from '#stores/page.ts';
  import ActionsBar from '#ui/actions/ActionsBar.svelte';
  import SearchAction from '#ui/actions/SearchAction.svelte';
  import ActionButton from '#ui/actions/ActionButton.svelte';
  import Dropdown from '#ui/dropdown/Dropdown.svelte';
  import DropdownItem from '#ui/dropdown/DropdownItem.svelte';
  import ExpandableTable from '#ui/table/ExpandableTable.svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import type { Column } from '#ui/table/types.ts';
  import {
    filterRuns,
    formatRunDate,
    formatRunDuration,
    getRunNumber,
    RUN_DATE_FILTER_OPTIONS,
    RUN_STATUS_FILTER_OPTIONS,
    type RunDateFilter,
    type RunLog,
    type RunStatusFilter,
  } from '#lib/client/utils/runHistory.ts';

  /** Runs, newest first. */
  export let runs: T[] = [];
  /**
   * Table columns. The shared keys `runNumber`, `date`, `duration` and `status` render here;
   * every other key renders through the `cell` slot.
   */
  export let columns: Column<T>[];
  /** Prefix of the persisted search key; the Arr instance id is appended. */
  export let searchKeyPrefix: string;
  /** Feature-specific text match, given the lowercased query. The run status always matches. */
  export let matchesQuery: (run: T, queryLower: string) => boolean;
  /** Optional feature-specific filter, driven by controls in the `filters` slot. */
  export let extraFilter: ((run: T) => boolean) | null = null;
  export let emptyMessage: string;

  let searchStore: SearchStore = createSearchStore();
  let debouncedQuery: Readable<string> = searchStore.debouncedQuery;
  $: if ($page?.params?.id) {
    searchStore = getPersistentSearchStore(`${searchKeyPrefix}:${$page.params.id}`);
    debouncedQuery = searchStore.debouncedQuery;
  }

  let dateFilter: RunDateFilter = 'all';
  let statusFilter: RunStatusFilter = 'all';

  $: filteredRuns = filterRuns(runs, {
    query: $debouncedQuery,
    matchesQuery,
    date: dateFilter,
    status: statusFilter,
    extraFilter,
  });

  let expandedIds: Set<string | number> = new Set();

  // ExpandableTable's slot props widen to its `object` constraint; restore the run type for the slots below.
  const asRun = (row: object): T => row as T;

  const statusConfig = {
    success: { variant: 'success' as const, icon: Check },
    partial: { variant: 'warning' as const, icon: AlertTriangle },
    failed: { variant: 'danger' as const, icon: X },
    skipped: { variant: 'neutral' as const, icon: X },
  };
</script>

<div class="-mx-4 bg-neutral-50 px-4 pt-2 pb-6 md:-mx-8 md:px-8 dark:bg-neutral-900">
  <div class="mb-4">
    <ActionsBar>
      <SearchAction {searchStore} placeholder="Search runs..." />

      <ActionButton icon={Calendar} hasDropdown square label="Filter by date">
        <Dropdown slot="dropdown" position="right" mobilePosition="middle" role="menu" label="Filter by date">
          {#each RUN_DATE_FILTER_OPTIONS as option}
            <DropdownItem
              label={option.label}
              role="menuitemradio"
              selected={dateFilter === option.value}
              on:click={() => (dateFilter = option.value)}
            />
          {/each}
        </Dropdown>
      </ActionButton>

      <slot name="filters" />

      <ActionButton icon={CircleDot} hasDropdown square label="Filter by status">
        <Dropdown slot="dropdown" position="right" mobilePosition="middle" role="menu" label="Filter by status">
          {#each RUN_STATUS_FILTER_OPTIONS as option}
            <DropdownItem
              label={option.label}
              role="menuitemradio"
              selected={statusFilter === option.value}
              on:click={() => (statusFilter = option.value)}
            />
          {/each}
        </Dropdown>
      </ActionButton>
    </ActionsBar>
  </div>

  <ExpandableTable
    {columns}
    data={filteredRuns}
    getRowId={(row) => row.id}
    bind:expandedRows={expandedIds}
    chevronPosition="right"
    flushExpanded={true}
    {emptyMessage}
    responsive
  >
    <svelte:fragment slot="cell" let:row let:column>
      {#if column.key === 'runNumber'}
        <span class="font-mono text-neutral-500 dark:text-neutral-500">
          #{getRunNumber(runs, row)}
        </span>
      {:else if column.key === 'date'}
        <div class="flex items-center gap-2">
          <span class="text-neutral-600 dark:text-neutral-400">
            {formatRunDate(row.startedAt)}
          </span>
          <slot name="date-badges" row={asRun(row)} />
        </div>
      {:else if column.key === 'duration'}
        <span class="font-mono text-xs text-neutral-600 dark:text-neutral-400">
          {formatRunDuration(row.startedAt, row.completedAt)}
        </span>
      {:else if column.key === 'status'}
        {@const config = statusConfig[row.status] || statusConfig.failed}
        <Badge variant={config.variant} icon={config.icon} size="md">
          {row.status.charAt(0).toUpperCase() + row.status.slice(1)}
        </Badge>
      {:else}
        <slot name="cell" row={asRun(row)} {column} />
      {/if}
    </svelte:fragment>

    <svelte:fragment slot="expanded" let:row>
      <slot name="expanded" row={asRun(row)} />
    </svelte:fragment>
  </ExpandableTable>
</div>
