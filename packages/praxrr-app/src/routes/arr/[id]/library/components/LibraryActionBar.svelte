<script lang="ts">
  import {
    Check,
    SlidersHorizontal,
    TableProperties,
    RefreshCw,
    ExternalLink,
    ChevronLeft,
    ChevronRight,
    Rows3,
  } from 'lucide-svelte';
  import ActionsBar from '#ui/actions/ActionsBar.svelte';
  import SearchAction from '#ui/actions/SearchAction.svelte';
  import ActionButton from '#ui/actions/ActionButton.svelte';
  import Dropdown from '#ui/dropdown/Dropdown.svelte';
  import DropdownItem from '#ui/dropdown/DropdownItem.svelte';
  import IconCheckbox from '#ui/form/IconCheckbox.svelte';
  import NumberInput from '#ui/form/NumberInput.svelte';
  import { type SearchStore } from '#stores/search.ts';
  import { uniqueId } from '#lib/client/utils/uniqueId.ts';

  type FilterOperator = 'eq' | 'neq';
  type FilterField = 'qualityName' | 'qualityProfileName';

  interface ActiveFilter {
    field: FilterField;
    operator: FilterOperator;
    value: string | number | boolean;
    label: string;
  }

  export let searchStore: SearchStore;
  export let visibleColumns: Set<string>;
  export let toggleableColumns: readonly string[];
  export let columnLabels: Record<string, string>;
  export let activeFilters: ActiveFilter[];
  export let uniqueQualities: string[];
  export let uniqueProfiles: string[];

  export let onToggleColumn: (key: string) => void;
  export let onToggleFilter: (
    field: FilterField,
    operator: FilterOperator,
    value: string | number | boolean,
    label: string
  ) => void;
  export let onRefresh: () => void;
  export let onOpen: () => void = () => {};
  export let instanceType: string = 'radarr';
  export let page: number = 1;
  export let pageSize: number = 100;
  export let totalRecords: number = 0;
  export let totalPages: number = 0;
  export let hasNext: boolean = false;
  export let isPaginationLoading: boolean = false;
  export let openUrl = '';
  export let onPreviousPage: () => void = () => {};
  export let onNextPage: () => void = () => {};
  export let onChangePageSize: (nextSize: number) => void = () => {};
  export let disablePaginationControls: boolean = false;

  $: displayStart = totalRecords > 0 ? (page - 1) * pageSize + 1 : 0;
  $: displayEnd = totalRecords > 0 ? Math.min(page * pageSize, totalRecords) : 0;
  $: isFirstPage = page <= 1;
  $: hasVisibleNext = page < totalPages || hasNext;
  $: isPreviousDisabled = disablePaginationControls || isPaginationLoading || isFirstPage;
  $: isNextDisabled = disablePaginationControls || isPaginationLoading || !hasVisibleNext;
  $: displayTotalPages = Math.max(1, totalPages);

  $: isRadarr = instanceType === 'radarr';
  $: isLidarr = instanceType === 'lidarr';
  $: searchPlaceholder = isRadarr ? 'Search movies...' : isLidarr ? 'Search albums...' : 'Search series...';
  $: openLabel = isRadarr ? 'Open in Radarr' : isLidarr ? 'Open in Lidarr' : 'Open in Sonarr';
  $: filterDescription = isRadarr
    ? 'Filter movies by quality or profile'
    : isLidarr
      ? 'Filter albums by profile'
      : 'Filter series by profile';

  function onPageSizeInput(value: number) {
    if (value <= 0) return;
    onChangePageSize(value);
  }

  function handleOpen() {
    if (openUrl) {
      window.open(openUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    onOpen();
  }

  const filterDescId = uniqueId('library-filter-desc');
  const qualityHeaderId = uniqueId('library-filter-quality');
  const profileHeaderId = uniqueId('library-filter-profile');
  const columnsHeaderId = uniqueId('library-columns-header');
</script>

<ActionsBar>
  <SearchAction {searchStore} placeholder={searchPlaceholder} responsive />
  <ActionButton icon={SlidersHorizontal} hasDropdown={true} dropdownPosition="right" label="Filter library">
    <svelte:fragment slot="dropdown" let:dropdownPosition let:open>
      <Dropdown
        position={dropdownPosition}
        mobilePosition="middle"
        minWidth="16rem"
        role="menu"
        label="Filter library"
        describedby={filterDescId}
      >
        <div role="presentation" class="border-b border-neutral-100 px-4 py-3 dark:border-neutral-700">
          <p id={filterDescId} class="text-xs text-neutral-500 dark:text-neutral-400">
            {filterDescription}
          </p>
        </div>
        <div role="presentation" class="max-h-96 overflow-y-auto">
          {#if uniqueProfiles.length === 0 && (!isRadarr || uniqueQualities.length === 0)}
            <DropdownItem disabled label="No options" />
          {/if}
          <!-- Quality Filter (Radarr only) -->
          {#if isRadarr && uniqueQualities.length > 0}
            <div
              class="border-b border-neutral-100 dark:border-neutral-700"
              role="group"
              aria-labelledby={qualityHeaderId}
            >
              <div role="presentation" class="bg-neutral-50 px-3 py-2 dark:bg-neutral-800">
                <span
                  id={qualityHeaderId}
                  class="text-xs font-medium tracking-wider text-neutral-500 uppercase dark:text-neutral-400"
                >
                  Quality
                </span>
              </div>
              {#each uniqueQualities as quality}
                <button
                  tabindex="-1"
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={!!activeFilters.find((f) => f.field === 'qualityName' && f.value === quality)}
                  on:click={() => onToggleFilter('qualityName', 'eq', quality, quality)}
                  class="flex w-full items-center justify-between gap-3 px-4 py-2 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700 {activeFilters.find(
                    (f) => f.field === 'qualityName' && f.value === quality
                  )
                    ? 'bg-neutral-50 dark:bg-neutral-700'
                    : ''}"
                >
                  <span class="text-neutral-700 dark:text-neutral-300">{quality}</span>
                  <IconCheckbox
                    decorative
                    checked={!!activeFilters.find((f) => f.field === 'qualityName' && f.value === quality)}
                    icon={Check}
                    color="blue"
                    shape="circle"
                  />
                </button>
              {/each}
            </div>
          {/if}

          <!-- Profile Filter -->
          <div role="group" aria-labelledby={profileHeaderId}>
            <div role="presentation" class="bg-neutral-50 px-3 py-2 dark:bg-neutral-800">
              <span
                id={profileHeaderId}
                class="text-xs font-medium tracking-wider text-neutral-500 uppercase dark:text-neutral-400"
              >
                Profile
              </span>
            </div>
            {#each uniqueProfiles as profile}
              <button
                tabindex="-1"
                type="button"
                role="menuitemcheckbox"
                aria-checked={!!activeFilters.find((f) => f.field === 'qualityProfileName' && f.value === profile)}
                on:click={() => onToggleFilter('qualityProfileName', 'eq', profile, profile)}
                class="flex w-full items-center justify-between gap-3 px-4 py-2 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700 {activeFilters.find(
                  (f) => f.field === 'qualityProfileName' && f.value === profile
                )
                  ? 'bg-neutral-50 dark:bg-neutral-700'
                  : ''}"
              >
                <span class="text-neutral-700 dark:text-neutral-300">{profile}</span>
                <IconCheckbox
                  decorative
                  checked={!!activeFilters.find((f) => f.field === 'qualityProfileName' && f.value === profile)}
                  icon={Check}
                  color="blue"
                  shape="circle"
                />
              </button>
            {/each}
          </div>
        </div>
      </Dropdown>
    </svelte:fragment>
  </ActionButton>
  <ActionButton icon={TableProperties} hasDropdown={true} dropdownPosition="right" label="Toggle columns">
    <svelte:fragment slot="dropdown" let:dropdownPosition let:open>
      <Dropdown
        position={dropdownPosition}
        mobilePosition="middle"
        minWidth="14rem"
        role="menu"
        label="Toggle columns"
        describedby={columnsHeaderId}
      >
        <div role="presentation" class="border-b border-neutral-100 px-4 py-3 dark:border-neutral-700">
          <p id={columnsHeaderId} class="text-xs text-neutral-500 dark:text-neutral-400">
            Toggle visible table columns
          </p>
        </div>
        <div role="group" aria-labelledby={columnsHeaderId} class="py-1">
          {#each toggleableColumns as colKey}
            <button
              tabindex="-1"
              type="button"
              role="menuitemcheckbox"
              aria-checked={visibleColumns.has(colKey)}
              on:click={() => onToggleColumn(colKey)}
              class="flex w-full items-center justify-between gap-3 px-4 py-2 text-sm transition-colors hover:bg-neutral-100 dark:hover:bg-neutral-700 {visibleColumns.has(
                colKey
              )
                ? 'bg-neutral-50 dark:bg-neutral-700'
                : ''}"
            >
              <span class="text-neutral-700 dark:text-neutral-300">{columnLabels[colKey]}</span>
              <IconCheckbox decorative checked={visibleColumns.has(colKey)} icon={Check} color="blue" shape="circle" />
            </button>
          {:else}
            <DropdownItem disabled label="No options" />
          {/each}
        </div>
      </Dropdown>
    </svelte:fragment>
  </ActionButton>
  <ActionButton icon={RefreshCw} hasDropdown={true} dropdownPosition="right" label="Refresh library">
    <svelte:fragment slot="dropdown" let:dropdownPosition let:close>
      <Dropdown position={dropdownPosition} minWidth="10rem" role="menu" label="Refresh library">
        <button
          tabindex="-1"
          type="button"
          role="menuitem"
          on:click={() => onRefresh()}
          class="w-full rounded-lg px-4 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-700"
        >
          Refresh library
        </button>
      </Dropdown>
    </svelte:fragment>
  </ActionButton>
  <ActionButton icon={ExternalLink} hasDropdown={true} dropdownPosition="right" label={openLabel}>
    <svelte:fragment slot="dropdown" let:dropdownPosition let:close>
      <Dropdown position={dropdownPosition} minWidth="10rem" role="menu" label={openLabel}>
        <button
          tabindex="-1"
          type="button"
          role="menuitem"
          on:click={() => handleOpen()}
          class="w-full rounded-lg px-4 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-700"
        >
          {openLabel}
        </button>
      </Dropdown>
    </svelte:fragment>
  </ActionButton>
  <ActionButton
    icon={Rows3}
    hasDropdown={true}
    popupRole="dialog"
    dropdownPosition="right"
    disabled={disablePaginationControls || isPaginationLoading}
    label="Rows per page"
  >
    <svelte:fragment slot="dropdown" let:dropdownPosition>
      <Dropdown position={dropdownPosition} minWidth="10rem" role="dialog" label="Rows per page">
        <div class="p-3">
          <label for="libraryPageSize" class="mb-2 block text-xs font-medium text-neutral-600 dark:text-neutral-400">
            Rows per page
          </label>
          <NumberInput
            name="libraryPageSize"
            id="libraryPageSize"
            bind:value={pageSize}
            min={10}
            max={250}
            step={10}
            onchange={onPageSizeInput}
            disabled={disablePaginationControls || isPaginationLoading}
          />
        </div>
      </Dropdown>
    </svelte:fragment>
  </ActionButton>
</ActionsBar>

<div class="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
  <p role="status" aria-live="polite" aria-atomic="true" class="text-sm text-neutral-600 dark:text-neutral-400">
    Showing {displayStart}-{displayEnd} of {totalRecords} records
  </p>
  <nav aria-label="Library pagination" class="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
    <button
      type="button"
      aria-label="Previous page"
      disabled={isPreviousDisabled}
      on:click={onPreviousPage}
      class="rounded p-1 transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-neutral-700"
    >
      <ChevronLeft size={20} />
    </button>
    <span>Page {page} of {displayTotalPages}</span>
    <button
      type="button"
      aria-label="Next page"
      disabled={isNextDisabled}
      on:click={onNextPage}
      class="rounded p-1 transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-neutral-700"
    >
      <ChevronRight size={20} />
    </button>
  </nav>
</div>
