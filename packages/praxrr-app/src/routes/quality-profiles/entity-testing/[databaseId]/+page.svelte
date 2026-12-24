<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { browser } from '$app/env';
  import { Info, Clapperboard, Film, Tv, Plus, Sliders, Check } from 'lucide-svelte';
  import Tabs from '#ui/navigation/tabs/Tabs.svelte';
  import ActionsBar from '#ui/actions/ActionsBar.svelte';
  import ActionButton from '#ui/actions/ActionButton.svelte';
  import SearchAction from '#ui/actions/SearchAction.svelte';
  import Modal from '#ui/modal/Modal.svelte';
  import Dropdown from '#ui/dropdown/Dropdown.svelte';
  import DropdownItem from '#ui/dropdown/DropdownItem.svelte';
  import AddEntityModal from './components/AddEntityModal.svelte';
  import ReleaseModal from './components/ReleaseModal.svelte';
  import ImportReleasesModal from './components/ImportReleasesModal.svelte';
  import EntityTable from './components/EntityTable.svelte';
  import EntityTestingEmptyState from './components/EntityTestingEmptyState.svelte';
  import EntityTestingInfoModal from './components/EntityTestingInfoModal.svelte';
  import { createDataPageStore } from '#lib/client/stores/dataPage.ts';
  import { alertStore } from '#lib/client/alerts/store.ts';
  import type { PageData } from './$types';
  import type { TestEntity, TestRelease } from '#shared/pcd/display.ts';
  import { readOnlyMessage, type EvaluateResponse, type ReleaseEvaluation } from './entityTestingPage.ts';

  export let data: PageData;

  // Local state for evaluations (fetched lazily on expand)
  // Keyed by releaseId for quick lookup
  let evaluations: Record<number, ReleaseEvaluation> = {};
  let loadingEntityIds = new Set<number>();
  let fetchedEntityIds = new Set<number>();
  let expandedRows = new Set<number>();

  $: if (data.currentDatabase) {
    evaluations = {};
    loadingEntityIds = new Set();
    fetchedEntityIds = new Set();
    expandedRows = new Set();
  }

  function notifyReadOnly() {
    alertStore.add('info', readOnlyMessage);
  }

  $: if (browser && data.currentDatabase?.id) {
    localStorage.setItem('entityTestingDatabase', String(data.currentDatabase.id));
  }

  onMount(() => {
    if (!data.parserAvailable) {
      alertStore.add('warning', 'Parser service unavailable. Release scoring disabled.', 0);
    }

    const stored = localStorage.getItem('entityTesting.selectedProfileId');
    if (stored) {
      const id = parseInt(stored, 10);
      if (data.qualityProfiles.some((p) => p.id === id)) {
        selectedProfileId = id;
      }
    }
  });

  function setSelectedProfile(id: number | null) {
    selectedProfileId = id;
    if (id !== null) {
      localStorage.setItem('entityTesting.selectedProfileId', String(id));
    } else {
      localStorage.removeItem('entityTesting.selectedProfileId');
    }
  }

  let selectedProfileId: number | null = null;

  async function fetchEvaluations(entity: TestEntity) {
    if (fetchedEntityIds.has(entity.id) || loadingEntityIds.has(entity.id)) {
      return; // Already fetched or in progress
    }

    if (entity.releases.length === 0) {
      fetchedEntityIds.add(entity.id);
      fetchedEntityIds = fetchedEntityIds;
      return;
    }

    loadingEntityIds.add(entity.id);
    loadingEntityIds = loadingEntityIds;

    try {
      const response = await fetch('/api/v1/entity-testing/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          databaseId: data.currentDatabase.id,
          releases: entity.releases.map((r) => ({
            id: r.id,
            title: r.title,
            type: entity.type,
          })),
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to fetch evaluations');
      }

      const result: EvaluateResponse = await response.json();

      for (const evaluation of result.evaluations) {
        evaluations[evaluation.releaseId] = evaluation;
      }
      evaluations = evaluations; // Trigger reactivity

      fetchedEntityIds.add(entity.id);
      fetchedEntityIds = fetchedEntityIds;
    } catch (err) {
      console.error('Failed to fetch evaluations:', err);
      alertStore.add('error', 'Failed to evaluate releases');
    } finally {
      loadingEntityIds.delete(entity.id);
      loadingEntityIds = loadingEntityIds;
    }
  }

  function handleExpand(e: CustomEvent<{ entity: TestEntity }>) {
    fetchEvaluations(e.detail.entity);
  }

  $: calculateScore = (releaseId: number, entityType: 'movie' | 'series'): number | null => {
    if (!selectedProfileId) return null;

    const evaluation = evaluations[releaseId];
    if (!evaluation || !evaluation.cfMatches) return null;

    const profile = data.qualityProfiles.find((p) => p.id === selectedProfileId);
    if (!profile) return null;

    const profileScores = data.cfScoresData.profiles.find((p) => p.profileName === profile.name);
    if (!profileScores) return null;

    const arrType = entityType === 'movie' ? 'radarr' : 'sonarr';
    let totalScore = 0;

    for (const [cfName, matches] of Object.entries(evaluation.cfMatches)) {
      if (!matches) continue;

      const cfScore = profileScores.scores[cfName];
      if (cfScore) {
        const score = cfScore[arrType];
        if (score !== null) {
          totalScore += score;
        }
      }
    }

    return totalScore;
  };
  $: selectedProfile = selectedProfileId ? data.qualityProfiles.find((p) => p.id === selectedProfileId) : null;

  let showInfoModal = false;
  let showAddModal = false;

  let showDeleteModal = false;
  let entityToDelete: TestEntity | null = null;
  let deleteFormRef: HTMLFormElement | null = null;

  let showReleaseModal = false;
  let releaseModalMode: 'create' | 'edit' = 'create';
  let releaseEntityType: 'movie' | 'series' = 'movie';
  let releaseEntityTmdbId: number = 0;
  let currentRelease: TestRelease | null = null;

  let showDeleteReleaseModal = false;
  let releaseToDelete: TestRelease | null = null;
  let deleteReleaseFormRef: HTMLFormElement | null = null;

  let showImportModal = false;
  let importEntity: TestEntity | null = null;

  let deleteLayer: 'user' | 'base' = data.canWriteToBase ? 'base' : 'user';
  let deleteReleaseLayer: 'user' | 'base' = data.canWriteToBase ? 'base' : 'user';

  let moviesSelected = true;
  let seriesSelected = true;

  // Prevent unchecking if it's the only one selected
  function toggleMovies() {
    if (moviesSelected && !seriesSelected) return;
    moviesSelected = !moviesSelected;
  }

  function toggleSeries() {
    if (seriesSelected && !moviesSelected) return;
    seriesSelected = !seriesSelected;
  }

  $: searchPlaceholder = (() => {
    if (moviesSelected && seriesSelected) return 'Search movies, TV series...';
    if (moviesSelected) return 'Search movies...';
    if (seriesSelected) return 'Search TV series...';
    return 'Search...';
  })();

  const { search, filtered, setItems } = createDataPageStore(data.testEntities, {
    storageKey: 'entityTestingView',
    searchKeys: ['title'],
    searchKey: `entityTestingSearch:${data.currentDatabase.id}`,
  });

  $: setItems(data.testEntities);

  $: typeFilteredEntities = ($filtered as TestEntity[]).filter((entity) => {
    if (moviesSelected && seriesSelected) return true;
    if (moviesSelected) return entity.type === 'movie';
    if (seriesSelected) return entity.type === 'series';
    return true;
  });

  $: tabs = data.databases.map((db) => ({
    label: db.name,
    href: `/quality-profiles/entity-testing/${db.id}`,
    active: db.id === data.currentDatabase.id,
  }));

  function handleConfirmDelete(e: CustomEvent<{ entity: TestEntity; formRef: HTMLFormElement }>) {
    if (!data.canWriteToBase) {
      notifyReadOnly();
      return;
    }
    entityToDelete = e.detail.entity;
    deleteFormRef = e.detail.formRef;
    showDeleteModal = true;
  }

  async function handleDeleteConfirm() {
    showDeleteModal = false;
    deleteLayer = data.canWriteToBase ? 'base' : 'user';
    await tick();
    if (deleteFormRef) {
      deleteFormRef.requestSubmit();
    }
    entityToDelete = null;
    deleteFormRef = null;
  }

  function handleDeleteCancel() {
    showDeleteModal = false;
    entityToDelete = null;
    deleteFormRef = null;
  }

  function handleAddRelease(e: CustomEvent<{ entityType: 'movie' | 'series'; entityTmdbId: number }>) {
    if (!data.canWriteToBase) {
      notifyReadOnly();
      return;
    }
    releaseEntityType = e.detail.entityType;
    releaseEntityTmdbId = e.detail.entityTmdbId;
    releaseModalMode = 'create';
    currentRelease = null;
    showReleaseModal = true;
  }

  function handleEditRelease(
    e: CustomEvent<{ entityType: 'movie' | 'series'; entityTmdbId: number; release: TestRelease }>
  ) {
    if (!data.canWriteToBase) {
      notifyReadOnly();
      return;
    }
    releaseEntityType = e.detail.entityType;
    releaseEntityTmdbId = e.detail.entityTmdbId;
    releaseModalMode = 'edit';
    currentRelease = e.detail.release;
    showReleaseModal = true;
  }

  function handleConfirmDeleteRelease(e: CustomEvent<{ release: TestRelease; formRef: HTMLFormElement }>) {
    if (!data.canWriteToBase) {
      notifyReadOnly();
      return;
    }
    releaseToDelete = e.detail.release;
    deleteReleaseFormRef = e.detail.formRef;
    showDeleteReleaseModal = true;
  }

  async function handleDeleteReleaseConfirm() {
    showDeleteReleaseModal = false;
    deleteReleaseLayer = data.canWriteToBase ? 'base' : 'user';
    await tick();
    if (deleteReleaseFormRef) {
      deleteReleaseFormRef.requestSubmit();
    }
    releaseToDelete = null;
    deleteReleaseFormRef = null;
  }

  function handleDeleteReleaseCancel() {
    showDeleteReleaseModal = false;
    releaseToDelete = null;
    deleteReleaseFormRef = null;
  }

  function handleImportReleases(e: CustomEvent<{ entity: TestEntity }>) {
    if (!data.canWriteToBase) {
      notifyReadOnly();
      return;
    }
    importEntity = e.detail.entity;
    showImportModal = true;
  }
</script>

<svelte:head>
  <title>Entity Testing - {data.currentDatabase.name} - Praxrr</title>
</svelte:head>

<div class="space-y-6 px-4 pt-4 pb-8 md:px-8">
  <Tabs {tabs} responsive />

  <ActionsBar className="w-full justify-center md:w-full md:mx-auto">
    <SearchAction searchStore={search} placeholder={searchPlaceholder} responsive />
    <ActionButton
      icon={Plus}
      label="Add test entity"
      on:click={() => (data.canWriteToBase ? (showAddModal = true) : notifyReadOnly())}
    />
    <ActionButton
      icon={Sliders}
      hasDropdown={true}
      dropdownPosition="middle"
      square={!selectedProfile}
      label={selectedProfile ? `Quality profile: ${selectedProfile.name}` : 'Select quality profile'}
    >
      {#if selectedProfile}
        <span class="ml-2 text-sm text-neutral-700 dark:text-neutral-300">{selectedProfile.name}</span>
      {/if}
      <Dropdown slot="dropdown" position="middle" role="menu" label="Quality profile">
        <DropdownItem
          label="No Profile"
          role="menuitemradio"
          selected={selectedProfileId === null}
          on:click={() => setSelectedProfile(null)}
        />
        {#each data.qualityProfiles as profile}
          <DropdownItem
            label={profile.name}
            role="menuitemradio"
            selected={selectedProfileId === profile.id}
            on:click={() => setSelectedProfile(profile.id)}
          />
        {/each}
      </Dropdown>
    </ActionButton>
    <ActionButton icon={Clapperboard} hasDropdown={true} dropdownPosition="middle" label="Filter by type">
      <Dropdown slot="dropdown" position="middle" role="menu" label="Filter by type">
        <DropdownItem
          icon={Film}
          label="Movies"
          role="menuitemcheckbox"
          selected={moviesSelected}
          on:click={toggleMovies}
        />
        <DropdownItem
          icon={Tv}
          label="TV Series"
          role="menuitemcheckbox"
          selected={seriesSelected}
          on:click={toggleSeries}
        />
      </Dropdown>
    </ActionButton>
    <ActionButton icon={Info} label="How entity testing works" on:click={() => (showInfoModal = true)} />
  </ActionsBar>

  <div class="mt-6">
    {#if data.testEntities.length === 0}
      <EntityTestingEmptyState tmdbConfigured={data.tmdbConfigured} databaseName={data.currentDatabase.name} />
    {:else}
      <EntityTable
        entities={typeFilteredEntities}
        {evaluations}
        {loadingEntityIds}
        {selectedProfileId}
        qualityProfiles={data.qualityProfiles}
        cfScoresData={data.cfScoresData}
        {calculateScore}
        {deleteLayer}
        {deleteReleaseLayer}
        bind:expandedRows
        on:expand={handleExpand}
        on:confirmDelete={handleConfirmDelete}
        on:addRelease={handleAddRelease}
        on:importReleases={handleImportReleases}
        on:editRelease={handleEditRelease}
        on:confirmDeleteRelease={handleConfirmDeleteRelease}
      />
    {/if}
  </div>
</div>

<EntityTestingInfoModal bind:open={showInfoModal} />

<AddEntityModal
  bind:open={showAddModal}
  existingEntities={data.testEntities}
  canWriteToBase={data.canWriteToBase}
  tmdbConfigured={data.tmdbConfigured}
/>

<Modal
  bind:open={showDeleteModal}
  header="Delete Entity"
  bodyMessage="Are you sure you want to delete {entityToDelete?.title}? This will also remove all associated test releases."
  confirmText="Delete"
  confirmDanger={true}
  size="sm"
  on:confirm={handleDeleteConfirm}
  on:cancel={handleDeleteCancel}
/>

<ReleaseModal
  bind:open={showReleaseModal}
  mode={releaseModalMode}
  entityType={releaseEntityType}
  entityTmdbId={releaseEntityTmdbId}
  release={currentRelease}
  canWriteToBase={data.canWriteToBase}
/>

<Modal
  bind:open={showDeleteReleaseModal}
  header="Delete Release"
  bodyMessage="Are you sure you want to delete this test release?"
  confirmText="Delete"
  confirmDanger={true}
  size="sm"
  on:confirm={handleDeleteReleaseConfirm}
  on:cancel={handleDeleteReleaseCancel}
/>

<ImportReleasesModal
  bind:open={showImportModal}
  entity={importEntity}
  arrInstances={data.arrInstances}
  canWriteToBase={data.canWriteToBase}
/>
