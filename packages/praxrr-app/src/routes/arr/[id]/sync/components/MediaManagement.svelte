<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import MediaManagementSelectors from './MediaManagementSelectors.svelte';
  import SyncFooter from './SyncFooter.svelte';
  import { alertStore } from '#lib/client/alerts/store.ts';
  import { submitFormAction } from '#lib/client/utils/submitFormAction.ts';
  import type { SectionType } from '#sync/types.ts';
  import type { SectionLiveStatus } from '../liveSync.ts';
  import {
    encodeValue,
    parseSelectionValue,
    type Database,
    type SelectionOption,
    type TrashGuideMediaManagementSource,
  } from './mediaManagementSection.ts';

  export let databases: Database[];
  export let trashGuideSources: TrashGuideMediaManagementSource[] = [];
  export let state: {
    namingDatabaseId: number | null;
    namingConfigName: string | null;
    qualityDefinitionsDatabaseId: number | null;
    qualityDefinitionsConfigName: string | null;
    mediaSettingsDatabaseId: number | null;
    mediaSettingsConfigName: string | null;
  } = {
    namingDatabaseId: null,
    namingConfigName: null,
    qualityDefinitionsDatabaseId: null,
    qualityDefinitionsConfigName: null,
    mediaSettingsDatabaseId: null,
    mediaSettingsConfigName: null,
  };

  // TRaSH selection state
  let trashNamingSelection: { sourceId: number; itemName: string } | null = null;
  let trashQualityDefinitionsSelection: { sourceId: number; itemName: string } | null = null;

  // Initialize TRaSH selections from server data
  $: {
    if (trashNamingSelection === null) {
      for (const source of trashGuideSources) {
        if (source.selectedNaming) {
          trashNamingSelection = { sourceId: source.sourceId, itemName: source.selectedNaming };
          break;
        }
      }
    }
    if (trashQualityDefinitionsSelection === null) {
      for (const source of trashGuideSources) {
        if (source.selectedQualityDefinitions) {
          trashQualityDefinitionsSelection = {
            sourceId: source.sourceId,
            itemName: source.selectedQualityDefinitions,
          };
          break;
        }
      }
    }
  }

  // Capture savedState after hydration so initial load is not reported as dirty
  let savedStateCaptured = false;
  $: {
    if (!savedStateCaptured) {
      savedState = buildCurrentState();
      savedStateCaptured = true;
    }
  }

  // Expose TRaSH selection state for parent validation
  export let hasTrashNaming = false;
  export let hasTrashQualityDefinitions = false;
  $: hasTrashNaming = trashNamingSelection !== null;
  $: hasTrashQualityDefinitions = trashQualityDefinitionsSelection !== null;

  function getNamingOptions(): SelectionOption[] {
    const options: SelectionOption[] = [];
    for (const db of databases) {
      for (const config of db.namingConfigs) {
        options.push({
          value: encodeValue('pcd', db.id, config.name),
          label: `${db.name} / ${config.name}`,
        });
      }
    }
    for (const source of trashGuideSources) {
      for (const name of source.namingEntities) {
        options.push({
          value: encodeValue('trash', source.sourceId, name),
          label: `${source.sourceName} / ${name}`,
        });
      }
    }
    return options;
  }

  function getQualityDefinitionsOptions(): SelectionOption[] {
    const options: SelectionOption[] = [];
    for (const db of databases) {
      for (const config of db.qualityDefinitionsConfigs) {
        options.push({
          value: encodeValue('pcd', db.id, config.name),
          label: `${db.name} / ${config.name}`,
        });
      }
    }
    for (const source of trashGuideSources) {
      for (const name of source.qualitySizeEntities) {
        options.push({
          value: encodeValue('trash', source.sourceId, name),
          label: `${source.sourceName} / ${name}`,
        });
      }
    }
    return options;
  }

  function getMediaSettingsOptions(): SelectionOption[] {
    const options: SelectionOption[] = [];
    for (const db of databases) {
      for (const config of db.mediaSettingsConfigs) {
        options.push({
          value: encodeValue('pcd', db.id, config.name),
          label: `${db.name} / ${config.name}`,
        });
      }
    }
    return options;
  }

  $: namingOptions = databases && trashGuideSources && getNamingOptions();
  $: qualityDefinitionsOptions = databases && trashGuideSources && getQualityDefinitionsOptions();
  $: mediaSettingsOptions = databases && getMediaSettingsOptions();

  $: namingValue = (() => {
    if (trashNamingSelection) {
      return encodeValue('trash', trashNamingSelection.sourceId, trashNamingSelection.itemName);
    }
    if (state.namingDatabaseId !== null && state.namingConfigName) {
      return encodeValue('pcd', state.namingDatabaseId, state.namingConfigName);
    }
    return '';
  })();

  $: qualityDefinitionsValue = (() => {
    if (trashQualityDefinitionsSelection) {
      return encodeValue('trash', trashQualityDefinitionsSelection.sourceId, trashQualityDefinitionsSelection.itemName);
    }
    if (state.qualityDefinitionsDatabaseId !== null && state.qualityDefinitionsConfigName) {
      return encodeValue('pcd', state.qualityDefinitionsDatabaseId, state.qualityDefinitionsConfigName);
    }
    return '';
  })();

  $: mediaSettingsValue =
    state.mediaSettingsDatabaseId !== null && state.mediaSettingsConfigName
      ? encodeValue('pcd', state.mediaSettingsDatabaseId, state.mediaSettingsConfigName)
      : '';

  function selectNaming(value: string) {
    const parsed = parseSelectionValue(value);
    if (!parsed) {
      state = { ...state, namingDatabaseId: null, namingConfigName: null };
      trashNamingSelection = null;
      return;
    }
    if (parsed.sourceType === 'pcd') {
      state = { ...state, namingDatabaseId: parsed.databaseId, namingConfigName: parsed.configName };
      trashNamingSelection = null;
    } else {
      state = { ...state, namingDatabaseId: null, namingConfigName: null };
      trashNamingSelection = { sourceId: parsed.sourceId, itemName: parsed.itemName };
    }
  }

  function selectQuality(value: string) {
    const parsed = parseSelectionValue(value);
    if (!parsed) {
      state = {
        ...state,
        qualityDefinitionsDatabaseId: null,
        qualityDefinitionsConfigName: null,
      };
      trashQualityDefinitionsSelection = null;
      return;
    }
    if (parsed.sourceType === 'pcd') {
      state = {
        ...state,
        qualityDefinitionsDatabaseId: parsed.databaseId,
        qualityDefinitionsConfigName: parsed.configName,
      };
      trashQualityDefinitionsSelection = null;
    } else {
      state = {
        ...state,
        qualityDefinitionsDatabaseId: null,
        qualityDefinitionsConfigName: null,
      };
      trashQualityDefinitionsSelection = { sourceId: parsed.sourceId, itemName: parsed.itemName };
    }
  }

  function selectMedia(value: string) {
    const parsed = parseSelectionValue(value);
    if (!parsed || parsed.sourceType !== 'pcd') {
      state = { ...state, mediaSettingsDatabaseId: null, mediaSettingsConfigName: null };
      return;
    }
    state = {
      ...state,
      mediaSettingsDatabaseId: parsed.databaseId,
      mediaSettingsConfigName: parsed.configName,
    };
  }

  export async function saveSection(): Promise<boolean> {
    return await handleSave();
  }

  export let syncTrigger: 'manual' | 'on_pull' | 'on_change' | 'schedule' = 'manual';
  export let cronExpression: string = '0 * * * *';
  export let previewEnabled = false;
  export let previewConfig: unknown = null;
  export let previewSection: SectionType | null = null;
  export let lastSyncedAt: string | null = null;
  export let liveStatus: SectionLiveStatus = 'idle';

  let saving = false;
  let syncing = false;

  function buildCurrentState(): string {
    return JSON.stringify({
      state,
      syncTrigger,
      cronExpression,
      trashNaming: trashNamingSelection,
      trashQualityDefinitions: trashQualityDefinitionsSelection,
    });
  }

  // Track saved state for dirty detection
  let savedState = buildCurrentState();
  $: currentState = JSON.stringify({
    state,
    syncTrigger,
    cronExpression,
    trashNaming: trashNamingSelection,
    trashQualityDefinitions: trashQualityDefinitionsSelection,
  });
  export let isDirty = false;
  $: isDirty = currentState !== savedState;

  $: {
    const hasAnySelection =
      (state.namingDatabaseId !== null && state.namingConfigName !== null) ||
      trashNamingSelection !== null ||
      (state.qualityDefinitionsDatabaseId !== null && state.qualityDefinitionsConfigName !== null) ||
      trashQualityDefinitionsSelection !== null ||
      (state.mediaSettingsDatabaseId !== null && state.mediaSettingsConfigName !== null);

    if (!hasAnySelection) {
      previewEnabled = false;
    } else if (isDirty) {
      previewEnabled = true;
    } else {
      previewEnabled = lastSyncedAt === null;
    }
  }

  async function saveTrashGuideMediaManagementSelections(): Promise<void> {
    // Collect which sources need naming/qualityDefinitions selections saved
    const sourceSelections: Record<number, { sectionType: string; itemName: string }[]> = {};

    if (trashNamingSelection) {
      const list = sourceSelections[trashNamingSelection.sourceId] ?? [];
      list.push({ sectionType: 'naming', itemName: trashNamingSelection.itemName });
      sourceSelections[trashNamingSelection.sourceId] = list;
    }

    if (trashQualityDefinitionsSelection) {
      const list = sourceSelections[trashQualityDefinitionsSelection.sourceId] ?? [];
      list.push({ sectionType: 'qualityDefinitions', itemName: trashQualityDefinitionsSelection.itemName });
      sourceSelections[trashQualityDefinitionsSelection.sourceId] = list;
    }

    // Save for each TRaSH source that has or had naming/qualityDefinitions selections
    for (const source of trashGuideSources) {
      const hasExistingSelections = source.selectedNaming !== null || source.selectedQualityDefinitions !== null;
      const newSelections = sourceSelections[source.sourceId];

      if (!newSelections && !hasExistingSelections) {
        continue;
      }

      const formData = new FormData();
      formData.set('sourceId', String(source.sourceId));
      formData.set('mergeMediaManagementSelections', 'true');
      formData.set('selections', JSON.stringify(newSelections ?? []));

      const result = await submitFormAction(
        'saveTrashGuideSource',
        formData,
        'Failed to save TRaSH media management selections'
      );

      if (!result.ok) {
        throw new Error(result.message);
      }
    }
  }

  async function handleSave(): Promise<boolean> {
    saving = true;
    try {
      const formData = new FormData();
      formData.set('namingDatabaseId', state.namingDatabaseId?.toString() ?? '');
      formData.set('namingConfigName', state.namingConfigName ?? '');
      formData.set('qualityDefinitionsDatabaseId', state.qualityDefinitionsDatabaseId?.toString() ?? '');
      formData.set('qualityDefinitionsConfigName', state.qualityDefinitionsConfigName ?? '');
      formData.set('mediaSettingsDatabaseId', state.mediaSettingsDatabaseId?.toString() ?? '');
      formData.set('mediaSettingsConfigName', state.mediaSettingsConfigName ?? '');
      formData.set('trigger', syncTrigger);
      formData.set('cron', cronExpression);

      const result = await submitFormAction(
        'saveMediaManagement',
        formData,
        'Failed to save media management sync config'
      );

      if (!result.ok) {
        alertStore.add('error', result.message);
        return false;
      }

      await saveTrashGuideMediaManagementSelections();
      alertStore.add('success', 'Media management sync config saved');
      savedState = buildCurrentState();
      await invalidateAll().catch(() => undefined);
      return true;
    } catch (error) {
      alertStore.add('error', error instanceof Error ? error.message : 'Failed to save media management sync config');
      return false;
    } finally {
      saving = false;
    }
  }

  async function handleSync() {
    syncing = true;
    try {
      const result = await submitFormAction('syncMediaManagement', new FormData(), 'Sync failed');

      if (result.ok) {
        alertStore.add('info', typeof result.data.message === 'string' ? result.data.message : 'Sync queued');
        await invalidateAll().catch(() => undefined);
      } else {
        alertStore.add('error', result.message);
      }
    } catch {
      alertStore.add('error', 'Sync failed');
    } finally {
      syncing = false;
    }
  }

  export async function syncSection() {
    await handleSync();
  }
</script>

<div class="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
  <!-- Header -->
  <div class="border-b border-neutral-200 px-6 py-4 dark:border-neutral-800">
    <h2 class="text-xl font-semibold text-neutral-900 dark:text-neutral-50">Media Management</h2>
    <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
      Select which database config to use for each media management setting
    </p>
  </div>

  <!-- Content -->
  <MediaManagementSelectors
    {namingOptions}
    {namingValue}
    {qualityDefinitionsOptions}
    {qualityDefinitionsValue}
    {mediaSettingsOptions}
    {mediaSettingsValue}
    {selectNaming}
    {selectQuality}
    {selectMedia}
  />

  <SyncFooter
    bind:syncTrigger
    bind:cronExpression
    {saving}
    {syncing}
    {isDirty}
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
