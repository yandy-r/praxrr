<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { Loader2, Check, CircuitBoard, ArrowDownAZ, ArrowUpAZ } from 'lucide-svelte';
  import ActionsBar from '#ui/actions/ActionsBar.svelte';
  import SearchAction from '#ui/actions/SearchAction.svelte';
  import ActionButton from '#ui/actions/ActionButton.svelte';
  import Dropdown from '#ui/dropdown/Dropdown.svelte';
  import DropdownItem from '#ui/dropdown/DropdownItem.svelte';
  import IconCheckbox from '#ui/form/IconCheckbox.svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import type { SearchStore } from '#stores/search.ts';
  import type { TestEntity } from '#shared/pcd/display.ts';
  import {
    formatSize,
    type GroupedRelease,
    type LibraryItem,
    type SortDirection,
    type SortField,
  } from '../importReleasesModal.ts';

  export let entity: TestEntity | null;
  export let selectedItem: LibraryItem | null;
  export let selectedSeason: number | null;
  export let loadingReleases: boolean;
  export let releaseSearchStore: SearchStore;
  export let sortField: SortField;
  export let sortDirection: SortDirection;
  export let allFilteredSelected: boolean;
  export let releases: GroupedRelease[];
  export let filteredReleases: GroupedRelease[];
  export let selectedReleases: Set<string>;

  const dispatch = createEventDispatcher<{
    changeSeason: number;
    setSortField: SortField;
    selectAllReleases: void;
    toggleRelease: string;
  }>();
</script>

{#if entity?.type === 'series' && selectedSeason === null}
  <!-- Season Selection for TV Series -->
  <div class="space-y-3">
    <p class="text-sm text-neutral-600 dark:text-neutral-400">Select a season to search for releases:</p>
    <div class="flex flex-wrap gap-2">
      {#each selectedItem?.seasons || [] as season}
        <button
          type="button"
          class="rounded-lg border border-neutral-200 px-4 py-2 text-sm font-medium transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
          on:click={() => dispatch('changeSeason', season)}
        >
          Season {season}
        </button>
      {/each}
    </div>
  </div>
{:else if loadingReleases}
  <div class="flex flex-col items-center justify-center gap-2 p-8">
    <Loader2 size={24} class="animate-spin text-neutral-400" />
    <p class="text-sm text-neutral-500 dark:text-neutral-400">
      Searching indexers{entity?.type === 'series' ? ` for season ${selectedSeason}` : ''}...
    </p>
  </div>
{:else}
  <!-- Season buttons for switching (TV series only) -->
  {#if entity?.type === 'series' && selectedItem?.seasons}
    <div class="flex flex-wrap gap-2">
      {#each selectedItem.seasons as season}
        <button
          type="button"
          class="rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors {selectedSeason === season
            ? 'border-accent-500 bg-accent-50 text-accent-700 dark:bg-accent-900/30 dark:text-accent-300'
            : 'border-neutral-200 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800'}"
          on:click={() => dispatch('changeSeason', season)}
        >
          S{season}
        </button>
      {/each}
    </div>
  {/if}

  <ActionsBar>
    <SearchAction searchStore={releaseSearchStore} placeholder="Search releases..." />
    <ActionButton
      icon={sortDirection === 'asc' ? ArrowUpAZ : ArrowDownAZ}
      hasDropdown={true}
      dropdownPosition="right"
      label="Sort by"
    >
      <svelte:fragment slot="dropdown" let:dropdownPosition>
        <Dropdown position={dropdownPosition} role="menu" label="Sort by">
          <DropdownItem
            label="Title"
            role="menuitemradio"
            selected={sortField === 'title'}
            on:click={() => dispatch('setSortField', 'title')}
          />
          <DropdownItem
            label="Size"
            role="menuitemradio"
            selected={sortField === 'size'}
            on:click={() => dispatch('setSortField', 'size')}
          />
          <DropdownItem
            label="Indexers"
            role="menuitemradio"
            selected={sortField === 'indexers'}
            on:click={() => dispatch('setSortField', 'indexers')}
          />
        </Dropdown>
      </svelte:fragment>
    </ActionButton>
    <ActionButton icon={CircuitBoard} hasDropdown={true} dropdownPosition="right" label="Select releases">
      <svelte:fragment slot="dropdown" let:dropdownPosition let:close>
        <Dropdown position={dropdownPosition} role="menu" label="Select releases">
          <DropdownItem
            label={allFilteredSelected ? 'Deselect All' : 'Select All'}
            role="menuitem"
            on:click={() => {
              close();
              dispatch('selectAllReleases');
            }}
          />
        </Dropdown>
      </svelte:fragment>
    </ActionButton>
  </ActionsBar>

  {#if releases.length === 0}
    <div class="rounded-lg border border-neutral-200 p-8 text-center dark:border-neutral-700">
      <p class="text-neutral-500 dark:text-neutral-400">
        No releases found{entity?.type === 'series' ? ` for season ${selectedSeason}` : ''}.
      </p>
    </div>
  {:else}
    <div class="overflow-y-auto rounded-lg border border-neutral-200 dark:border-neutral-700">
      <div class="divide-y divide-neutral-200 dark:divide-neutral-700">
        {#each filteredReleases as release}
          <button
            type="button"
            class="flex w-full cursor-pointer items-center justify-between gap-3 p-3 text-left transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800"
            aria-pressed={selectedReleases.has(release.title)}
            on:click={() => dispatch('toggleRelease', release.title)}
          >
            <div class="min-w-0 flex-1">
              <p class="truncate font-mono text-xs text-neutral-900 dark:text-neutral-100">
                {release.title}
              </p>
              <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span class="font-mono text-xs text-neutral-500 dark:text-neutral-400">
                  {formatSize(release.size)}
                </span>
                {#if release.languages.length > 0}
                  <span class="text-xs text-neutral-400">•</span>
                  <span class="text-xs text-neutral-500 dark:text-neutral-400">
                    {release.languages.join(', ')}
                  </span>
                {/if}
                {#each release.indexers as indexer}
                  <Badge variant="neutral">{indexer}</Badge>
                {/each}
                {#each release.flags as flag}
                  <Badge variant="accent">{flag}</Badge>
                {/each}
              </div>
            </div>
            <IconCheckbox decorative checked={selectedReleases.has(release.title)} icon={Check} />
          </button>
        {/each}
      </div>
    </div>
  {/if}
{/if}
