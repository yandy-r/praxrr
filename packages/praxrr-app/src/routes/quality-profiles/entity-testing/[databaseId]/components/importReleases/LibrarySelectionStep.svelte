<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { Loader2, Check, Server } from 'lucide-svelte';
  import ActionsBar from '#ui/actions/ActionsBar.svelte';
  import SearchAction from '#ui/actions/SearchAction.svelte';
  import ActionButton from '#ui/actions/ActionButton.svelte';
  import Dropdown from '#ui/dropdown/Dropdown.svelte';
  import DropdownItem from '#ui/dropdown/DropdownItem.svelte';
  import IconCheckbox from '#ui/form/IconCheckbox.svelte';
  import type { SearchStore } from '#stores/search.ts';
  import type { TestEntity } from '#shared/pcd/display.ts';
  import type { LibraryItem } from '../importReleasesModal.ts';

  export let entity: TestEntity | null;
  export let filteredInstances: Array<{ id: number; name: string; type: 'radarr' | 'sonarr' }>;
  export let selectedInstance: { id: number; name: string; type: 'radarr' | 'sonarr' } | undefined;
  export let selectedInstanceId: number | null;
  export let searchStore: SearchStore;
  export let loadingLibrary: boolean;
  export let libraryItems: LibraryItem[];
  export let potentialMatches: LibraryItem[];
  export let filteredLibrary: LibraryItem[];
  export let selectedItem: LibraryItem | null;

  const dispatch = createEventDispatcher<{
    selectInstance: number;
  }>();
</script>

{#if filteredInstances.length === 0}
  <div class="rounded-lg border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-700 dark:bg-neutral-800">
    <p class="text-sm text-neutral-600 dark:text-neutral-300">
      No {entity?.type === 'movie' ? 'Radarr' : 'Sonarr'} instances configured.
      <a href="/settings/arr" class="text-accent-600 dark:text-accent-400 font-medium hover:underline">
        Configure in Settings
      </a>
    </p>
  </div>
{:else}
  <ActionsBar>
    <SearchAction {searchStore} placeholder="Search library..." />
    <ActionButton
      icon={Server}
      hasDropdown={true}
      dropdownPosition="right"
      square={!selectedInstance}
      label={selectedInstance ? `Instance: ${selectedInstance.name}` : 'Select instance'}
    >
      {#if selectedInstance}
        <span class="ml-2 text-sm text-neutral-700 dark:text-neutral-300">{selectedInstance.name}</span>
      {/if}
      <svelte:fragment slot="dropdown" let:dropdownPosition>
        <Dropdown position={dropdownPosition} role="menu" label="Select instance">
          {#each filteredInstances as instance}
            <DropdownItem
              label={instance.name}
              role="menuitemradio"
              selected={selectedInstanceId === instance.id}
              on:click={() => dispatch('selectInstance', instance.id)}
            />
          {/each}
        </Dropdown>
      </svelte:fragment>
    </ActionButton>
  </ActionsBar>

  <!-- Library Selection -->
  {#if selectedInstanceId}
    {#if loadingLibrary}
      <div class="flex items-center justify-center p-8">
        <Loader2 size={24} class="animate-spin text-neutral-400" />
      </div>
    {:else if libraryItems.length === 0}
      <div class="rounded-lg border border-neutral-200 p-8 text-center dark:border-neutral-700">
        <p class="text-neutral-500 dark:text-neutral-400">No items found in library.</p>
      </div>
    {:else}
      <!-- Potential Matches -->
      {#if potentialMatches.length > 0}
        <div class="space-y-2">
          <p class="text-xs font-medium text-neutral-500 dark:text-neutral-400">Suggested Match</p>
          <div class="overflow-y-auto rounded-lg border border-neutral-200 dark:border-neutral-700">
            <div class="divide-y divide-neutral-200 dark:divide-neutral-700">
              {#each potentialMatches as item}
                <button
                  type="button"
                  class="flex w-full cursor-pointer items-center justify-between gap-3 p-3 text-left transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800"
                  aria-pressed={selectedItem?.id === item.id}
                  on:click={() => (selectedItem = selectedItem?.id === item.id ? null : item)}
                >
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                      {item.title}
                    </p>
                    {#if item.year}
                      <p class="text-xs text-neutral-500 dark:text-neutral-400">
                        {item.year}
                      </p>
                    {/if}
                  </div>
                  <IconCheckbox decorative checked={selectedItem?.id === item.id} icon={Check} />
                </button>
              {/each}
            </div>
          </div>
        </div>
      {:else}
        <p class="text-xs text-neutral-500 italic dark:text-neutral-400">
          This item might not be in your library. Select manually below.
        </p>
      {/if}

      <!-- All Items -->
      <div class="space-y-2">
        {#if potentialMatches.length > 0}
          <p class="text-xs font-medium text-neutral-500 dark:text-neutral-400">All Items</p>
        {/if}
        <div class="overflow-y-auto rounded-lg border border-neutral-200 dark:border-neutral-700">
          <div class="divide-y divide-neutral-200 dark:divide-neutral-700">
            {#each filteredLibrary as item}
              <button
                type="button"
                class="flex w-full cursor-pointer items-center justify-between gap-3 p-3 text-left transition-colors hover:bg-neutral-50 dark:hover:bg-neutral-800"
                aria-pressed={selectedItem?.id === item.id}
                on:click={() => (selectedItem = selectedItem?.id === item.id ? null : item)}
              >
                <div class="min-w-0 flex-1">
                  <p class="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                    {item.title}
                  </p>
                  {#if item.year}
                    <p class="text-xs text-neutral-500 dark:text-neutral-400">
                      {item.year}
                    </p>
                  {/if}
                </div>
                <IconCheckbox decorative checked={selectedItem?.id === item.id} icon={Check} />
              </button>
            {/each}
          </div>
        </div>
      </div>
    {/if}
  {:else}
    <div class="rounded-lg border border-neutral-200 p-8 text-center dark:border-neutral-700">
      <p class="text-neutral-500 dark:text-neutral-400">Select an instance to load library.</p>
    </div>
  {/if}
{/if}
