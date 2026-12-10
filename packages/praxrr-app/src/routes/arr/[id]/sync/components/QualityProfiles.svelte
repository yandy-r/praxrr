<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import SourceBadge from '#ui/badge/SourceBadge.svelte';
  import Toggle from '#ui/toggle/Toggle.svelte';
  import SyncFooter from './SyncFooter.svelte';
  import { alertStore } from '#lib/client/alerts/store.ts';
  import type { SectionType } from '#sync/types.ts';
  import type { SectionLiveStatus } from '../liveSync.ts';
  import { submitFormAction } from '#lib/client/utils/submitFormAction.ts';
  import QualityProfilesFilters from './QualityProfilesFilters.svelte';
  import QualityProfilesPagination from './QualityProfilesPagination.svelte';
  import {
    DEFAULT_CRON,
    PROFILE_PAGE_SIZE,
    buildCurrentState,
    buildServerTrashGuideState,
    buildTrashGuideStateKey,
    getAllProfilesForTrashSource,
    mergeNewTrashGuideProfiles,
    type DatabaseWithProfiles,
    type TrashGuideQualityProfileSource,
    type UnifiedProfileOption,
    type UnifiedSourceOption,
  } from './qualityProfilesSection.ts';

  export let databases: DatabaseWithProfiles[];
  export let trashGuideSources: TrashGuideQualityProfileSource[] = [];
  export let state: Record<number, Record<string, boolean>> = {};
  export let availableState: Record<number, Record<string, boolean>>;
  export let hasUnavailableSelections: boolean;
  export let syncTrigger: 'manual' | 'on_pull' | 'on_change' | 'schedule' = 'manual';
  export let cronExpression: string = '0 * * * *';
  export let canSave: boolean = true;
  export let warning: string | null = null;
  export let previewEnabled = false;
  export let previewConfig: unknown = null;
  export let previewSection: SectionType | null = null;
  export let lastSyncedAt: string | null = null;
  export let liveStatus: SectionLiveStatus = 'idle';

  let saving = false;
  let syncing = false;
  let canSync = false;
  let sourceFilter = 'all';
  let searchTerm = '';
  let currentPage = 1;
  let trashGuideStateKey = '';
  let trashGuideProfileState: Record<number, Record<string, boolean>> = {};

  let hasInitializedSavedState = false;
  let savedState = '';
  let currentState = '';
  $: currentState = buildCurrentState(
    selectedKeys,
    syncTrigger,
    cronExpression,
    trashGuideProfileState,
    trashGuideSources
  );
  $: if (!hasInitializedSavedState) {
    savedState = currentState;
    hasInitializedSavedState = true;
  }
  export let isDirty = false;
  $: isDirty = hasUnavailableSelections || (hasInitializedSavedState && currentState !== savedState);

  // Live reloads re-run the page load; a clean section adopts the server selections (and
  // re-baselines its saved snapshot), a dirty one keeps unsaved edits and only gains new profiles.
  let rebaselineSavedState = false;
  // Read through a function so this block does not statically depend on `isDirty`, which itself
  // derives from `trashGuideProfileState` (a reactive cycle otherwise). Runs before
  // `currentState` recomputes, so it compares the pre-reload edits against the saved snapshot.
  function hasUnsavedChanges(): boolean {
    return hasInitializedSavedState && currentState !== savedState;
  }
  $: {
    const nextKey = buildTrashGuideStateKey(trashGuideSources);
    if (nextKey !== trashGuideStateKey) {
      const serverState = buildServerTrashGuideState(trashGuideSources);
      if (hasUnsavedChanges()) {
        trashGuideProfileState = mergeNewTrashGuideProfiles(trashGuideProfileState, serverState);
      } else {
        trashGuideProfileState = serverState;
        rebaselineSavedState = true;
      }
      trashGuideStateKey = nextKey;
    }
  }
  $: if (rebaselineSavedState) {
    savedState = currentState;
    rebaselineSavedState = false;
  }

  $: selectedKeys = new Set(
    Object.entries(availableState).flatMap(([dbId, profiles]) =>
      Object.entries(profiles)
        .filter(([, selected]) => selected)
        .map(([profileName]) => `${dbId}-${profileName}`)
    )
  );
  $: selectedTrashGuideCount = Object.values(trashGuideProfileState).reduce((count, sourceState) => {
    return count + Object.values(sourceState).filter((selected) => selected).length;
  }, 0);
  $: totalSelectedCount = selectedKeys.size + selectedTrashGuideCount;
  $: canSync = totalSelectedCount > 0;
  $: {
    if (totalSelectedCount === 0) {
      previewEnabled = false;
    } else if (isDirty) {
      previewEnabled = true;
    } else {
      previewEnabled = lastSyncedAt === null;
    }
  }

  let pcdSourceOptions: UnifiedSourceOption[] = [];
  let trashSourceOptions: UnifiedSourceOption[] = [];
  let allSourceOptions: UnifiedSourceOption[] = [];
  let allProfileOptions: UnifiedProfileOption[] = [];

  $: pcdSourceOptions = databases
    .filter((db) => db.qualityProfiles.length > 0)
    .map((db) => ({
      key: `pcd:${db.id}`,
      label: db.name,
      sourceType: 'pcd',
      sourceName: db.name,
      sourceArrType: null,
    }));
  $: trashSourceOptions = trashGuideSources
    .filter((source) => getAllProfilesForTrashSource(source).length > 0)
    .map((source) => ({
      key: `trash:${source.sourceId}`,
      label: source.sourceName,
      sourceType: 'trash',
      sourceName: source.sourceName,
      sourceArrType: source.sourceArrType,
    }));
  $: allSourceOptions = [...pcdSourceOptions, ...trashSourceOptions];

  $: allProfileOptions = [
    ...databases.flatMap((db) =>
      db.qualityProfiles.map((profile) => ({
        key: `pcd:${db.id}:${profile.name}`,
        profileName: profile.name,
        sourceKey: `pcd:${db.id}`,
        sourceType: 'pcd' as const,
        sourceName: db.name,
        sourceArrType: null,
        databaseId: db.id,
        trashSourceId: null,
      }))
    ),
    ...trashGuideSources.flatMap((source) =>
      getAllProfilesForTrashSource(source).map((profileName) => ({
        key: `trash:${source.sourceId}:${profileName}`,
        profileName,
        sourceKey: `trash:${source.sourceId}`,
        sourceType: 'trash' as const,
        sourceName: source.sourceName,
        sourceArrType: source.sourceArrType,
        databaseId: null,
        trashSourceId: source.sourceId,
      }))
    ),
  ];
  $: filteredProfileOptions = allProfileOptions.filter((option) => {
    const sourceMatch = sourceFilter === 'all' || sourceFilter === option.sourceKey;
    if (!sourceMatch) {
      return false;
    }

    const normalizedSearch = searchTerm.trim().toLowerCase();
    if (!normalizedSearch) {
      return true;
    }

    return (
      option.profileName.toLowerCase().includes(normalizedSearch) ||
      option.sourceName.toLowerCase().includes(normalizedSearch)
    );
  });
  $: totalPages = Math.max(1, Math.ceil(filteredProfileOptions.length / PROFILE_PAGE_SIZE));
  $: if (currentPage > totalPages) {
    currentPage = 1;
  }
  $: startIndex = (currentPage - 1) * PROFILE_PAGE_SIZE;
  $: paginatedProfileOptions = filteredProfileOptions.slice(startIndex, startIndex + PROFILE_PAGE_SIZE);
  $: visibleStart = filteredProfileOptions.length === 0 ? 0 : startIndex + 1;
  $: visibleEnd = Math.min(filteredProfileOptions.length, startIndex + PROFILE_PAGE_SIZE);
  $: showSourceBadgeInToggle = sourceFilter === 'all';

  function setSourceFilter(value: string) {
    sourceFilter = value;
    currentPage = 1;
  }

  function setSearchTerm(value: string) {
    searchTerm = value;
    currentPage = 1;
  }

  function clearFilters() {
    sourceFilter = 'all';
    searchTerm = '';
    currentPage = 1;
  }

  function changePage(nextPage: number) {
    if (nextPage < 1 || nextPage > totalPages) {
      return;
    }
    currentPage = nextPage;
  }

  function isSelected(databaseId: number, profileName: string): boolean {
    return selectedKeys.has(`${databaseId}-${profileName}`);
  }

  function setProfile(databaseId: number, profileName: string, checked: boolean) {
    state = { ...state, [databaseId]: { ...state[databaseId], [profileName]: checked } };
  }

  function isTrashGuideProfileSelected(sourceId: number, profileName: string): boolean {
    return trashGuideProfileState[sourceId]?.[profileName] === true;
  }

  function setTrashGuideProfile(sourceId: number, profileName: string, checked: boolean) {
    trashGuideProfileState = {
      ...trashGuideProfileState,
      [sourceId]: {
        ...(trashGuideProfileState[sourceId] ?? {}),
        [profileName]: checked,
      },
    };
  }

  function isProfileOptionSelected(option: UnifiedProfileOption): boolean {
    if (option.sourceType === 'pcd' && typeof option.databaseId === 'number') {
      return isSelected(option.databaseId, option.profileName);
    }

    if (option.sourceType === 'trash' && typeof option.trashSourceId === 'number') {
      return isTrashGuideProfileSelected(option.trashSourceId, option.profileName);
    }

    return false;
  }

  function setProfileOption(option: UnifiedProfileOption, checked: boolean) {
    if (option.sourceType === 'pcd' && typeof option.databaseId === 'number') {
      setProfile(option.databaseId, option.profileName, checked);
      return;
    }

    if (option.sourceType === 'trash' && typeof option.trashSourceId === 'number') {
      setTrashGuideProfile(option.trashSourceId, option.profileName, checked);
    }
  }

  function getSelections(): { databaseId: number; profileName: string }[] {
    const selections: { databaseId: number; profileName: string }[] = [];
    for (const [dbId, profiles] of Object.entries(availableState)) {
      for (const [profileName, selected] of Object.entries(profiles)) {
        if (selected) {
          selections.push({ databaseId: parseInt(dbId), profileName });
        }
      }
    }
    return selections;
  }

  async function saveTrashGuideQualityProfiles(): Promise<void> {
    for (const source of trashGuideSources) {
      const sourceState = trashGuideProfileState[source.sourceId] ?? {};
      const selectedQualityProfiles = Object.entries(sourceState)
        .filter(([, selected]) => selected)
        .map(([profileName]) => ({
          sectionType: 'qualityProfiles',
          itemName: profileName,
        }));

      if (selectedQualityProfiles.length === 0 && !source.config) {
        continue;
      }

      const trigger = source.config?.trigger ?? 'manual';
      const cron = source.config?.cron?.trim() || DEFAULT_CRON;
      const formData = new FormData();
      formData.set('sourceId', String(source.sourceId));
      formData.set('trigger', trigger);
      if (trigger === 'schedule') {
        formData.set('cron', cron);
      }
      formData.set('selections', JSON.stringify(selectedQualityProfiles));

      const result = await submitFormAction(
        'saveTrashGuideSource',
        formData,
        'Failed to save quality profiles sync config'
      );

      if (!result.ok) {
        throw new Error(result.message);
      }
    }
  }

  export async function saveSection(): Promise<boolean> {
    return await handleSave();
  }

  export async function syncSection() {
    await handleSync();
  }

  async function handleSave(): Promise<boolean> {
    saving = true;
    const submittedState = state;
    const submittedAvailableState = availableState;
    try {
      const formData = new FormData();
      formData.set('selections', JSON.stringify(getSelections()));
      formData.set('trigger', syncTrigger);
      formData.set('cron', cronExpression);

      const result = await submitFormAction(
        'saveQualityProfiles',
        formData,
        'Failed to save quality profiles sync config'
      );

      if (!result.ok) {
        alertStore.add('error', result.message);
        return false;
      }

      if (state === submittedState) {
        state = submittedAvailableState;
      }
      await saveTrashGuideQualityProfiles();
      alertStore.add('success', 'Quality profiles sync config saved');
      savedState = currentState;
      await invalidateAll().catch(() => undefined);
      return true;
    } catch (error) {
      alertStore.add('error', error instanceof Error ? error.message : 'Failed to save quality profiles sync config');
      return false;
    } finally {
      saving = false;
    }
  }

  async function handleSync() {
    syncing = true;
    try {
      if (totalSelectedCount === 0) {
        alertStore.add('error', 'No quality profiles selected to sync');
        return;
      }

      const result = await submitFormAction('syncQualityProfiles', new FormData(), 'Quality profile sync failed');

      if (!result.ok) {
        throw new Error(result.message);
      }

      alertStore.add('info', typeof result.data.message === 'string' ? result.data.message : 'Sync queued');
      await invalidateAll().catch(() => undefined);
    } catch (error) {
      alertStore.add('error', error instanceof Error ? error.message : 'Sync failed');
    } finally {
      syncing = false;
    }
  }
</script>

<div class="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
  <div class="border-b border-neutral-200 px-6 py-4 dark:border-neutral-800">
    <h2 class="text-xl font-semibold text-neutral-900 dark:text-neutral-50">Quality Profiles</h2>
    <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
      Select quality profiles from connected sources to sync to this instance.
    </p>
  </div>

  <div class="space-y-4 p-6">
    <QualityProfilesFilters
      {sourceFilter}
      {searchTerm}
      {allSourceOptions}
      {setSourceFilter}
      {setSearchTerm}
      {clearFilters}
    />

    {#if hasUnavailableSelections}
      <p class="text-sm text-neutral-500 dark:text-neutral-400">
        Saving will remove unavailable quality profile selections.
      </p>
    {/if}

    {#if allProfileOptions.length === 0}
      <p class="text-sm text-neutral-500 dark:text-neutral-400">
        No quality profile sources are available for this instance.
      </p>
    {:else if filteredProfileOptions.length === 0}
      <p class="text-sm text-neutral-500 dark:text-neutral-400">
        No quality profiles match your selected source filters.
      </p>
    {:else}
      <div class="space-y-3">
        <div class="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
          <span>
            Showing {visibleStart}-{visibleEnd} of {filteredProfileOptions.length}
          </span>
          <span>{totalSelectedCount} selected</span>
        </div>

        <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
          {#each paginatedProfileOptions as option}
            <div class="space-y-1">
              <Toggle
                checked={isProfileOptionSelected(option)}
                label={option.profileName}
                ariaLabel={`Toggle quality profile ${option.profileName} from ${option.sourceName}`}
                on:change={(event) => setProfileOption(option, event.detail)}
              />
              {#if showSourceBadgeInToggle}
                <div class="px-1">
                  <SourceBadge
                    sourceType={option.sourceType}
                    sourceName={option.sourceName}
                    arrType={option.sourceArrType}
                    size="sm"
                  />
                </div>
              {/if}
            </div>
          {/each}
        </div>

        {#if totalPages > 1}
          <QualityProfilesPagination {currentPage} {totalPages} {changePage} />
        {/if}
      </div>
    {/if}
  </div>

  <SyncFooter
    bind:syncTrigger
    bind:cronExpression
    {saving}
    {syncing}
    {isDirty}
    {canSave}
    {canSync}
    {warning}
    {previewEnabled}
    {previewConfig}
    {previewSection}
    {liveStatus}
    on:previewGenerated
    on:previewError
    on:save={handleSave}
    on:sync={handleSync}
  />
</div>
