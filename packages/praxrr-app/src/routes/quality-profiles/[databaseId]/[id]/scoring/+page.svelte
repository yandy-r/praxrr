<script lang="ts">
  import { Info, Save, Loader2 } from 'lucide-svelte';
  import StickyCard from '#ui/card/StickyCard.svelte';
  import Button from '#ui/button/Button.svelte';
  import { getPersistentSearchStore, type SearchStore } from '#lib/client/stores/search.ts';
  import { onMount, tick } from 'svelte';
  import { page } from '#stores/page.ts';
  import { enhance } from '$app/forms';
  import { current, isDirty, initEdit, update } from '#lib/client/stores/dirty.ts';
  import { alertStore } from '#alerts/store.ts';
  import type { CustomFormatScoring } from '#shared/pcd/display.ts';
  import type { PageData } from './$types';
  import SimulateButton from './components/SimulateButton.svelte';
  import ScoringDisplay from './components/ScoringDisplay.svelte';
  import ScoringHelp from './components/ScoringHelp.svelte';
  import {
    buildCustomFormatScoresArray,
    buildInitialData,
    createBuiltInGroups,
    getDefaultSortKey,
    sortFormats,
    type SortDirection,
    type SortKey,
  } from './scoringValues';

  export let data: PageData;

  let searchStore: SearchStore;
  $: searchStore = getPersistentSearchStore(
    `qualityProfileScoringSearch:${$page.params.databaseId}:${$page.params.id}`,
    { debounceMs: 200 }
  );

  let showInfoModal = false;
  let showOptionsInfoModal = false;

  // Build initial data from server
  $: initialData = buildInitialData(data.scoring);

  // Initialize dirty tracking
  $: initEdit(initialData);

  // Reactive getters for current values
  $: minimumScore = ($current.minimumScore ?? 0) as number;
  $: upgradeUntilScore = ($current.upgradeUntilScore ?? 0) as number;
  $: upgradeScoreIncrement = ($current.upgradeScoreIncrement ?? 1) as number;
  $: customFormatScores = ($current.customFormatScores ?? {}) as Record<string, Record<string, number | null>>;
  $: customFormatEnabled = ($current.customFormatEnabled ?? {}) as Record<string, Record<string, boolean>>;

  // Save state
  let isSaving = false;
  let saveError: string | null = null;
  let selectedLayer: 'user' | 'base' = data.canWriteToBase ? 'base' : 'user';
  let formElement: HTMLFormElement;

  let sortState: { key: SortKey; direction: SortDirection } | null = null;

  // Tiling
  let tileColumns: number = 1;
  const TILING_STORAGE_KEY = 'scoring-tile-columns';

  // General options
  let hideUnscoredFormats: boolean = false;
  const HIDE_UNSCORED_STORAGE_KEY = 'scoring-hide-unscored';

  // Grouping
  type GroupKey = string;
  let selectedGroups = new Set<GroupKey>();

  const GROUPING_STORAGE_KEY = 'scoring-selected-groups';
  const CUSTOM_GROUPS_STORAGE_KEY = 'scoring-custom-groups';

  const builtInGroups = createBuiltInGroups();

  // Custom groups from localStorage
  let customGroups: Array<{ name: string; key: string; tags: string[]; custom: boolean }> = [];

  // Combined groups
  $: groups = [...builtInGroups, ...customGroups];

  // Check if current config matches active profile - uncheck if different
  $: if (currentProfileId && !isLoadingProfile) {
    const activeProfile = profiles.find((p) => p.id === currentProfileId);
    if (activeProfile) {
      const searchQuery = $searchStore.query ?? '';
      const selectedGroupsArray = [...selectedGroups];
      const customGroupsClean = customGroups.map(({ name, key, tags }) => ({ name, key, tags }));

      // Compare all settings
      const configChanged =
        searchQuery !== activeProfile.searchQuery ||
        JSON.stringify(sortState) !== JSON.stringify(activeProfile.sortState) ||
        JSON.stringify(selectedGroupsArray) !== JSON.stringify(activeProfile.selectedGroups) ||
        JSON.stringify(customGroupsClean) !== JSON.stringify(activeProfile.customGroups) ||
        tileColumns !== activeProfile.tileColumns ||
        hideUnscoredFormats !== activeProfile.hideUnscoredFormats;

      if (configChanged) {
        currentProfileId = null;
      }
    }
  }

  // Profiles
  type Profile = {
    id: string;
    name: string;
    searchQuery: string;
    sortState: { key: SortKey; direction: SortDirection } | null;
    selectedGroups: GroupKey[];
    customGroups: Array<{ name: string; key: string; tags: string[] }>;
    tileColumns: number;
    hideUnscoredFormats: boolean;
  };
  let profiles: Profile[] = [];
  let currentProfileId: string | null = null;
  let newProfileName = '';
  let isLoadingProfile = false;
  const PROFILES_STORAGE_KEY = 'scoring-profiles';

  onMount(() => {
    // Load custom groups from localStorage
    const savedCustomGroups = localStorage.getItem(CUSTOM_GROUPS_STORAGE_KEY);
    if (savedCustomGroups) {
      try {
        const parsed = JSON.parse(savedCustomGroups);
        customGroups = (parsed as Array<{ name: string; key: string; tags: string[] }>).map((g) => ({
          ...g,
          custom: true,
        }));
      } catch {
        customGroups = [];
      }
    }

    // Load grouping preference from localStorage
    const saved = localStorage.getItem(GROUPING_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as GroupKey[];
        selectedGroups = new Set(parsed.filter((key) => groups.some((g) => g.key === key)));
      } catch {
        selectedGroups = new Set();
      }
    }

    // Load tiling preference from localStorage
    const savedTiling = localStorage.getItem(TILING_STORAGE_KEY);
    if (savedTiling) {
      const parsed = parseInt(savedTiling, 10);
      if (!isNaN(parsed) && parsed >= 1 && parsed <= 3) {
        tileColumns = parsed;
      }
    }

    // Load hide unscored preference from localStorage
    const savedHideUnscored = localStorage.getItem(HIDE_UNSCORED_STORAGE_KEY);
    if (savedHideUnscored === 'true') {
      hideUnscoredFormats = true;
    }

    // Load profiles from localStorage
    const savedProfiles = localStorage.getItem(PROFILES_STORAGE_KEY);
    if (savedProfiles) {
      try {
        profiles = JSON.parse(savedProfiles);
      } catch {
        profiles = [];
      }
    }
  });

  function saveGroupingPreference() {
    localStorage.setItem(GROUPING_STORAGE_KEY, JSON.stringify([...selectedGroups]));
  }

  function toggleGroup(key: GroupKey) {
    if (selectedGroups.has(key)) {
      selectedGroups.delete(key);
    } else {
      selectedGroups.add(key);
    }
    selectedGroups = selectedGroups; // Trigger reactivity
    saveGroupingPreference();
  }

  function clearGrouping() {
    selectedGroups = new Set();
    saveGroupingPreference();
  }

  function setTileColumns(columns: number) {
    tileColumns = columns;
    localStorage.setItem(TILING_STORAGE_KEY, columns.toString());
  }

  function toggleHideUnscored() {
    hideUnscoredFormats = !hideUnscoredFormats;
    localStorage.setItem(HIDE_UNSCORED_STORAGE_KEY, hideUnscoredFormats.toString());
  }

  function saveCustomGroups() {
    const toSave = customGroups.map(({ name, key, tags }) => ({ name, key, tags }));
    localStorage.setItem(CUSTOM_GROUPS_STORAGE_KEY, JSON.stringify(toSave));
  }

  function addCustomGroup(name: string, tags: string[]) {
    const key = `custom-${Date.now()}`;
    customGroups = [...customGroups, { name, key, tags, custom: true }];
    saveCustomGroups();
  }

  function deleteCustomGroup(key: string) {
    customGroups = customGroups.filter((g) => g.key !== key);
    // Remove from selected groups if it was selected
    selectedGroups.delete(key);
    selectedGroups = selectedGroups;
    saveCustomGroups();
    saveGroupingPreference();
  }

  // Profile management
  function saveProfile(name: string) {
    const id = `profile-${Date.now()}`;
    const profile: Profile = {
      id,
      name,
      searchQuery: $searchStore.query ?? '',
      sortState,
      selectedGroups: [...selectedGroups],
      customGroups: customGroups.map(({ name, key, tags }) => ({ name, key, tags })),
      tileColumns,
      hideUnscoredFormats,
    };
    profiles = [...profiles, profile];
    localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(profiles));
    currentProfileId = id;
  }

  function loadProfile(id: string) {
    const profile = profiles.find((p) => p.id === id);
    if (!profile) return;

    isLoadingProfile = true;

    // Apply profile settings
    searchStore.setQuery(profile.searchQuery);
    sortState = profile.sortState as { key: SortKey; direction: SortDirection } | null;
    selectedGroups = new Set(profile.selectedGroups);
    customGroups = profile.customGroups.map((g) => ({ ...g, custom: true }));
    tileColumns = profile.tileColumns;
    hideUnscoredFormats = profile.hideUnscoredFormats;

    // Save to individual storage keys
    saveGroupingPreference();
    saveCustomGroups();
    localStorage.setItem(TILING_STORAGE_KEY, tileColumns.toString());
    localStorage.setItem(HIDE_UNSCORED_STORAGE_KEY, hideUnscoredFormats.toString());

    currentProfileId = id;
    isLoadingProfile = false;
  }

  function deleteProfile(id: string) {
    profiles = profiles.filter((p) => p.id !== id);
    localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(profiles));
    if (currentProfileId === id) {
      currentProfileId = null;
    }
  }

  function handleSaveProfile() {
    if (newProfileName.trim()) {
      saveProfile(newProfileName.trim());
      newProfileName = '';
    }
  }

  function loadDefaultProfile() {
    isLoadingProfile = true;

    // Apply default settings
    searchStore.setQuery('');
    sortState = { key: getDefaultSortKey(data.scoring?.arrTypes ?? []), direction: 'desc' };
    selectedGroups = new Set();
    customGroups = [];
    tileColumns = 1;
    hideUnscoredFormats = false;

    // Save to individual storage keys
    saveGroupingPreference();
    saveCustomGroups();
    localStorage.setItem(TILING_STORAGE_KEY, tileColumns.toString());
    localStorage.setItem(HIDE_UNSCORED_STORAGE_KEY, hideUnscoredFormats.toString());

    currentProfileId = null;
    isLoadingProfile = false;
  }

  $: scoring = data.scoring;
  // Compute filtered and sorted formats
  $: searchQuery = ($searchStore.query ?? '').trim().toLowerCase();
  $: filteredCustomFormats =
    scoring?.customFormats.filter((format) => {
      if (searchQuery && !format.name?.toLowerCase().includes(searchQuery)) {
        return false;
      }
      if (hideUnscoredFormats) {
        const hasAnyScore = scoring.arrTypes.some((arrType) => format.scores[arrType] !== null);
        if (!hasAnyScore) return false;
      }
      return true;
    }) || [];

  $: sortedCustomFormats = sortFormats(filteredCustomFormats, initialData.customFormatScores, sortState);
  $: groupedFormats = groupFormats(sortedCustomFormats, selectedGroups);

  // Apply default sort
  $: if (scoring && !sortState) {
    sortState = { key: getDefaultSortKey(scoring.arrTypes), direction: 'desc' };
  }

  $: customFormatScoresPayload = JSON.stringify(
    buildCustomFormatScoresArray(customFormatScores, initialData.customFormatScores)
  );

  // Handlers for score changes from ScoringTable
  function handleScoreChange(event: CustomEvent<{ formatName: string; arrType: string; score: number | null }>) {
    const { formatName, arrType, score } = event.detail;
    const newScores = { ...customFormatScores };
    if (!newScores[formatName]) newScores[formatName] = {};
    newScores[formatName][arrType] = score;
    update('customFormatScores', newScores);
  }

  function handleEnabledChange(event: CustomEvent<{ formatName: string; arrType: string; enabled: boolean }>) {
    const { formatName, arrType, enabled } = event.detail;
    const newEnabled = { ...customFormatEnabled };
    if (!newEnabled[formatName]) newEnabled[formatName] = {};
    newEnabled[formatName][arrType] = enabled;
    update('customFormatEnabled', newEnabled);
  }

  async function handleSaveClick() {
    selectedLayer = data.canWriteToBase ? 'base' : 'user';
    await tick();
    formElement?.requestSubmit();
  }

  function toggleSort(key: SortKey, defaultDirection: SortDirection = 'asc') {
    if (sortState?.key === key) {
      // Toggle direction
      sortState = { key, direction: sortState.direction === 'asc' ? 'desc' : 'asc' };
    } else {
      // New sort key
      sortState = { key, direction: defaultDirection };
    }
  }

  function groupFormats(formats: CustomFormatScoring[], selectedGroups: Set<GroupKey>) {
    // If no groups selected, show all formats in one table
    if (selectedGroups.size === 0) {
      return [{ name: null, formats }];
    }

    const result: { name: string | null; formats: CustomFormatScoring[] }[] = [];
    const assigned = new Set<string>();

    // Process each group in order
    for (const group of groups) {
      if (!selectedGroups.has(group.key)) continue;

      const groupFormats = formats.filter((format) => {
        // Skip if already assigned
        if (assigned.has(format.name)) return false;

        // Check if format has any of the group's tags
        return format.tags?.some((tag: string) => group.tags.includes(tag.toLowerCase()));
      });

      // Mark as assigned
      groupFormats.forEach((f) => assigned.add(f.name));

      result.push({ name: group.name, formats: groupFormats });
    }

    // Add remaining formats to "Other" group
    const otherFormats = formats.filter((f) => !assigned.has(f.name));
    if (otherFormats.length > 0) {
      result.push({ name: 'Other', formats: otherFormats });
    }

    return result;
  }
</script>

<svelte:head>
  <title>{data.profileName} - Scoring - {data.currentDatabase.name} - Praxrr</title>
</svelte:head>

{#if scoring}
  <StickyCard position="top">
    <svelte:fragment slot="left">
      <h1 class="text-neutral-900 dark:text-neutral-50">Scoring</h1>
      <p class="text-neutral-600 dark:text-neutral-400">Configure custom format scores</p>
    </svelte:fragment>
    <svelte:fragment slot="right">
      <div class="flex items-center gap-2">
        <Button text="Scoring" icon={Info} on:click={() => (showInfoModal = true)} />
        <Button text="Options" icon={Info} on:click={() => (showOptionsInfoModal = true)} />
        {#if data.profileName}
          <SimulateButton
            databaseId={Number($page.params.databaseId)}
            profileName={data.profileName ?? ''}
            arrTypes={data.scoring?.arrTypes ?? []}
          />
        {/if}
        <Button
          disabled={isSaving || !$isDirty}
          icon={isSaving ? Loader2 : Save}
          iconColor="text-blue-600 dark:text-blue-400"
          text={isSaving ? 'Saving...' : 'Save'}
          on:click={handleSaveClick}
        />
      </div>
    </svelte:fragment>
  </StickyCard>

  <!-- Hidden form for submission -->
  <form
    bind:this={formElement}
    method="POST"
    action="?/update"
    class="hidden"
    use:enhance={() => {
      isSaving = true;
      saveError = null;
      return async ({ result, update: formUpdate }) => {
        isSaving = false;
        if (result.type === 'success') {
          alertStore.add('success', 'Scoring saved!');
          // Mark as clean so navigation guard doesn't trigger
          initEdit(initialData);
          await formUpdate();
        } else if (result.type === 'failure') {
          saveError = (result.data as { error?: string })?.error || 'Failed to save';
          alertStore.add('error', saveError);
        }
      };
    }}
  >
    <input type="hidden" name="minimumScore" value={minimumScore} />
    <input type="hidden" name="upgradeUntilScore" value={upgradeUntilScore} />
    <input type="hidden" name="upgradeScoreIncrement" value={upgradeScoreIncrement} />
    <input type="hidden" name="customFormatScores" value={customFormatScoresPayload} />
    <input type="hidden" name="layer" value={selectedLayer} />
  </form>

  <ScoringDisplay
    {scoring}
    {minimumScore}
    {upgradeUntilScore}
    {upgradeScoreIncrement}
    {searchStore}
    {searchQuery}
    {sortState}
    {selectedGroups}
    {builtInGroups}
    {customGroups}
    {tileColumns}
    {hideUnscoredFormats}
    bind:newProfileName
    {currentProfileId}
    {profiles}
    {sortedCustomFormats}
    {groupedFormats}
    {customFormatScores}
    {customFormatEnabled}
    {toggleSort}
    {clearGrouping}
    {toggleGroup}
    {addCustomGroup}
    {deleteCustomGroup}
    {setTileColumns}
    {toggleHideUnscored}
    {handleSaveProfile}
    {loadDefaultProfile}
    {loadProfile}
    {deleteProfile}
    {handleScoreChange}
    {handleEnabledChange}
  />
{/if}

<ScoringHelp bind:showInfoModal bind:showOptionsInfoModal />
