<script lang="ts">
  import { enhance } from '$app/forms';
  import { tick } from 'svelte';
  import Modal from '#ui/modal/Modal.svelte';
  import { getPersistentSearchStore, type SearchStore } from '#stores/search.ts';
  import { alertStore } from '#alerts/store.ts';
  import type { TestEntity } from '#shared/pcd/display.ts';
  import { page } from '#stores/page.ts';
  import type { GroupedRelease, LibraryItem, SortDirection, SortField } from './importReleasesModal.ts';
  import ImportEntityInfo from './importReleases/ImportEntityInfo.svelte';
  import LibrarySelectionStep from './importReleases/LibrarySelectionStep.svelte';
  import ReleaseSelectionStep from './importReleases/ReleaseSelectionStep.svelte';

  export let open = false;
  export let entity: TestEntity | null = null;
  export let arrInstances: Array<{ id: number; name: string; type: 'radarr' | 'sonarr' }> = [];
  export let canWriteToBase: boolean = false;

  let saving = false;
  let formRef: HTMLFormElement;

  // Layer selection
  let selectedLayer: 'user' | 'base' = canWriteToBase ? 'base' : 'user';

  // Step management: 1 = select library item, 2 = select releases
  let step: 1 | 2 = 1;

  // Instance selection
  let selectedInstanceId: number | null = null;

  // Library items
  let libraryItems: LibraryItem[] = [];
  let loadingLibrary = false;

  // Search store for library filtering
  let searchStore: SearchStore;
  $: searchStore = getPersistentSearchStore(`entityTestingImportLibrarySearch:${$page.params.databaseId}`);

  // Selected item from library
  let selectedItem: LibraryItem | null = null;

  // Releases from search
  let releases: GroupedRelease[] = [];
  let loadingReleases = false;
  let selectedReleases: Set<string> = new Set(); // Track by title

  // Search store for release filtering
  let releaseSearchStore: SearchStore;
  $: releaseSearchStore = getPersistentSearchStore(`entityTestingImportReleaseSearch:${$page.params.databaseId}`);

  // Season selection for TV series (null = not selected yet)
  let selectedSeason: number | null = null;

  // Sort state for releases
  let sortField: SortField = 'size';
  let sortDirection: SortDirection = 'desc';

  function setSortField(field: SortField) {
    if (sortField === field) {
      sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      sortField = field;
      sortDirection = field === 'title' ? 'asc' : 'desc';
    }
  }

  async function changeSeason(season: number) {
    selectedSeason = season;
    await loadReleases();
  }

  // Filter instances by entity type
  $: filteredInstances = arrInstances.filter((i) =>
    entity?.type === 'movie' ? i.type === 'radarr' : i.type === 'sonarr'
  );

  // Get selected instance name
  $: selectedInstance = filteredInstances.find((i) => i.id === selectedInstanceId);

  // Auto-select first matching instance
  $: if (open && entity && filteredInstances.length > 0 && selectedInstanceId === null) {
    selectedInstanceId = filteredInstances[0].id;
  }

  // Load library when instance is selected
  $: if (selectedInstanceId && step === 1) {
    loadLibrary();
  }

  async function loadLibrary() {
    if (!selectedInstanceId) return;

    loadingLibrary = true;
    libraryItems = [];
    selectedItem = null;

    try {
      const response = await fetch(`/api/v1/arr/library?instanceId=${selectedInstanceId}`);
      const data = await response.json();

      if (data.error) {
        alertStore.add('error', data.error);
      } else {
        type LibraryApiItem = {
          id: number;
          title: string;
          year?: number;
          tmdbId?: number;
          tvdbId?: number;
          seasons?: Array<number | { seasonNumber: number }>;
        };
        libraryItems = (data.items || []).map((item: LibraryApiItem) => ({
          id: item.id,
          title: item.title,
          year: item.year,
          tmdbId: item.tmdbId,
          tvdbId: item.tvdbId,
          seasons: item.seasons?.map((s) => (typeof s === 'number' ? s : s.seasonNumber)),
        }));
      }
    } catch (err) {
      alertStore.add('error', 'Failed to load library');
    } finally {
      loadingLibrary = false;
    }
  }

  async function loadReleases() {
    if (!selectedInstanceId || !selectedItem) return;

    loadingReleases = true;
    releases = [];
    selectedReleases = new Set<string>();

    try {
      const params = new URLSearchParams({
        instanceId: String(selectedInstanceId),
        itemId: String(selectedItem.id),
      });
      // Add season for TV series
      if (entity?.type === 'series' && selectedSeason !== null) {
        params.set('season', String(selectedSeason));
      }
      const response = await fetch(`/api/v1/arr/releases?${params}`);
      const data = await response.json();

      if (data.error) {
        alertStore.add('error', data.error);
      } else {
        releases = data.releases || [];
      }
    } catch (err) {
      alertStore.add('error', 'Failed to fetch releases');
    } finally {
      loadingReleases = false;
    }
  }

  function selectInstance(id: number) {
    selectedInstanceId = id;
  }

  function toggleRelease(title: string) {
    if (selectedReleases.has(title)) {
      selectedReleases.delete(title);
    } else {
      selectedReleases.add(title);
    }
    selectedReleases = selectedReleases;
  }

  function selectAllReleases() {
    const allSelected = filteredReleases.every((r) => selectedReleases.has(r.title));
    if (allSelected) {
      // Deselect all filtered
      filteredReleases.forEach((r) => selectedReleases.delete(r.title));
    } else {
      // Select all filtered
      filteredReleases.forEach((r) => selectedReleases.add(r.title));
    }
    selectedReleases = selectedReleases;
  }

  $: allFilteredSelected = filteredReleases.length > 0 && filteredReleases.every((r) => selectedReleases.has(r.title));

  // Find potential matches based on tmdbId or title
  $: potentialMatches = entity
    ? libraryItems.filter((item) => {
        // For Radarr (movies), check tmdbId first
        if (entity.type === 'movie' && entity.tmdb_id && item.tmdbId) {
          return item.tmdbId === entity.tmdb_id;
        }
        // Fall back to title matching
        return item.title.toLowerCase() === entity.title.toLowerCase();
      })
    : [];

  // Get IDs of matches for filtering
  $: matchIds = new Set(potentialMatches.map((m) => m.id));

  // Filter and sort library items (excluding matches)
  $: filteredLibrary = (
    $searchStore.query
      ? libraryItems.filter(
          (item) => !matchIds.has(item.id) && item.title.toLowerCase().includes($searchStore.query.toLowerCase())
        )
      : libraryItems.filter((item) => !matchIds.has(item.id))
  ).sort((a, b) => a.title.localeCompare(b.title));

  // Filter and sort releases
  $: filteredReleases = (() => {
    let result = $releaseSearchStore.query
      ? releases.filter((r) => r.title.toLowerCase().includes($releaseSearchStore.query.toLowerCase()))
      : [...releases];

    // Sort
    result.sort((a, b) => {
      let cmp = 0;
      if (sortField === 'title') {
        cmp = a.title.localeCompare(b.title);
      } else if (sortField === 'size') {
        cmp = a.size - b.size;
      } else if (sortField === 'indexers') {
        cmp = a.indexers.length - b.indexers.length;
      }
      return sortDirection === 'asc' ? cmp : -cmp;
    });

    return result;
  })();

  async function handleConfirm() {
    if (step === 1) {
      if (!selectedItem) return;
      step = 2;
      // For movies, load releases immediately
      // For series, wait for user to select a season
      if (entity?.type === 'movie') {
        await loadReleases();
      }
    } else {
      // Step 2: Import selected releases
      if (selectedReleases.size === 0) return;
      selectedLayer = canWriteToBase ? 'base' : 'user';
      await tick();
      formRef?.requestSubmit();
    }
  }

  function handleBack() {
    step = 1;
    releases = [];
    selectedReleases = new Set<string>();
    releaseSearchStore.clear();
    selectedSeason = null;
  }

  function handleCancel() {
    open = false;
    resetState();
  }

  function resetState() {
    step = 1;
    selectedInstanceId = null;
    libraryItems = [];
    searchStore.clear();
    selectedItem = null;
    releases = [];
    selectedReleases = new Set<string>();
    releaseSearchStore.clear();
    sortField = 'size';
    sortDirection = 'desc';
    selectedSeason = null;
  }

  $: canConfirm =
    step === 1
      ? selectedItem !== null
      : entity?.type === 'series' && selectedSeason === null
        ? false
        : selectedReleases.size > 0;
  $: confirmText = step === 1 ? 'Next' : `Import (${selectedReleases.size})`;
  $: headerText =
    step === 1
      ? 'Import Releases'
      : entity?.type === 'series' && selectedSeason === null
        ? 'Select Season'
        : 'Select Releases';

  // Build the releases JSON for form submission
  $: releasesJson = JSON.stringify(
    releases
      .filter((r) => selectedReleases.has(r.title))
      .map((r) => ({
        entityType: entity?.type ?? 'movie',
        entityTmdbId: entity?.tmdb_id ?? 0,
        title: r.title,
        size_bytes: r.size,
        languages: r.languages,
        indexers: r.indexers,
        flags: r.flags,
      }))
  );
</script>

<Modal
  bind:open
  header={headerText}
  {confirmText}
  confirmDisabled={!canConfirm}
  size="xl"
  height="lg"
  on:cancel={step === 2 ? handleBack : handleCancel}
  on:confirm={handleConfirm}
>
  <div slot="body" class="space-y-4">
    <!-- Entity Info -->
    {#if entity}
      <ImportEntityInfo {entity} />
    {/if}

    {#if step === 1}
      <!-- Step 1: Select Library Item -->
      <LibrarySelectionStep
        {entity}
        {filteredInstances}
        {selectedInstance}
        {selectedInstanceId}
        {searchStore}
        {loadingLibrary}
        {libraryItems}
        {potentialMatches}
        {filteredLibrary}
        bind:selectedItem
        on:selectInstance={(e) => selectInstance(e.detail)}
      />
    {:else}
      <!-- Step 2: Select Releases -->
      <ReleaseSelectionStep
        {entity}
        {selectedItem}
        {selectedSeason}
        {loadingReleases}
        {releaseSearchStore}
        {sortField}
        {sortDirection}
        {allFilteredSelected}
        {releases}
        {filteredReleases}
        {selectedReleases}
        on:changeSeason={(e) => changeSeason(e.detail)}
        on:setSortField={(e) => setSortField(e.detail)}
        on:selectAllReleases={() => selectAllReleases()}
        on:toggleRelease={(e) => toggleRelease(e.detail)}
      />
    {/if}

    <!-- Hidden form for submission -->
    <form
      bind:this={formRef}
      method="POST"
      action="?/importReleases"
      class="hidden"
      use:enhance={() => {
        saving = true;
        return async ({ result, update }) => {
          if (result.type === 'failure' && result.data) {
            alertStore.add('error', (result.data as { error?: string }).error || 'Failed to import releases');
          } else if (result.type === 'success') {
            const data = result.data as { added?: number; skipped?: number };
            const added = data?.added ?? 0;
            const skipped = data?.skipped ?? 0;

            if (added === 0 && skipped > 0) {
              alertStore.add(
                'info',
                `All ${skipped} ${skipped === 1 ? 'release already exists' : 'releases already exist'}`
              );
            } else if (skipped > 0) {
              alertStore.add(
                'success',
                `Imported ${added} ${added === 1 ? 'release' : 'releases'}, skipped ${skipped} duplicate${skipped === 1 ? '' : 's'}`
              );
            } else {
              alertStore.add('success', `Imported ${added} ${added === 1 ? 'release' : 'releases'}`);
            }
            open = false;
            resetState();
          }
          await update();
          saving = false;
        };
      }}
    >
      <input type="hidden" name="releases" value={releasesJson} />
      <input type="hidden" name="layer" value={selectedLayer} />
    </form>
  </div>
</Modal>
