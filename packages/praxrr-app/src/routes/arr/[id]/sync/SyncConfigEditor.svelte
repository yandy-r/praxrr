<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types';
  import { onMount } from 'svelte';
  import { Info } from 'lucide-svelte';
  import InfoModal from '#ui/modal/InfoModal.svelte';
  import StickyCard from '#ui/card/StickyCard.svelte';
  import Button from '#ui/button/Button.svelte';
  import QualityProfiles from './components/QualityProfiles.svelte';
  import DelayProfiles from './components/DelayProfiles.svelte';
  import MediaManagement from './components/MediaManagement.svelte';
  import SyncFooter from './components/SyncFooter.svelte';
  import SyncPreviewPanel from './components/SyncPreviewPanel.svelte';
  import SyncHowItWorks from './components/SyncHowItWorks.svelte';
  import SyncPreviewQuickActions from './components/SyncPreviewQuickActions.svelte';
  import Toggle from '#ui/toggle/Toggle.svelte';
  import { alertStore } from '#alerts/store.ts';
  import type { SyncTrigger } from '#db/queries/arrSync.ts';
  import { initEdit, update, clear } from '#lib/client/stores/dirty.ts';
  import { submitFormAction } from '#lib/client/utils/submitFormAction.ts';
  import { filterQualityProfileState } from './qualityProfileState.ts';
  import { toSectionLiveStatus } from './liveSync.ts';
  import {
    buildProfileState,
    EMPTY_PREVIEW_SUMMARY,
    parsePreviewSummary,
    type SyncPreviewRouteState,
    type SyncPreviewSection,
    type SyncSectionActions,
  } from './syncConfigEditor.ts';

  export let data: PageData;

  let showInfoModal = false;
  let showPreviewModal = false;
  let previewState: SyncPreviewRouteState = {
    previewId: data.syncPreview.previewId,
    status: data.syncPreview.status,
    summary: data.syncPreview.summary ?? EMPTY_PREVIEW_SUMMARY,
    error: data.syncPreview.error,
    recoveryAction: data.syncPreview.recoveryAction,
  };
  let activePreviewSection: SyncPreviewSection | null = null;
  let isPreviewSectionActioning = false;

  let qualityProfilesSection: SyncSectionActions | null = null;
  let delayProfilesSection: SyncSectionActions | null = null;
  let mediaManagementSection: SyncSectionActions | null = null;

  const metadataProfilesSupported = data.metadataProfilesSupported;

  let qualityProfileState = buildProfileState(data.syncData.qualityProfiles.selections);
  let qualityProfileTrigger: SyncTrigger = data.syncData.qualityProfiles.config.trigger;
  let qualityProfileCron: string = data.syncData.qualityProfiles.config.cron || '0 * * * *';

  let delayProfileState = {
    databaseId: data.syncData.delayProfiles.databaseId,
    profileName: data.syncData.delayProfiles.profileName,
  };
  let delayProfileTrigger: SyncTrigger = data.syncData.delayProfiles.trigger;
  let delayProfileCron: string = data.syncData.delayProfiles.cron || '0 * * * *';

  let mediaManagementState = {
    namingDatabaseId: data.syncData.mediaManagement.namingDatabaseId,
    namingConfigName: data.syncData.mediaManagement.namingConfigName,
    qualityDefinitionsDatabaseId: data.syncData.mediaManagement.qualityDefinitionsDatabaseId,
    qualityDefinitionsConfigName: data.syncData.mediaManagement.qualityDefinitionsConfigName,
    mediaSettingsDatabaseId: data.syncData.mediaManagement.mediaSettingsDatabaseId,
    mediaSettingsConfigName: data.syncData.mediaManagement.mediaSettingsConfigName,
  };
  let mediaManagementTrigger: SyncTrigger = data.syncData.mediaManagement.trigger;
  let mediaManagementCron: string = data.syncData.mediaManagement.cron || '0 * * * *';

  let metadataProfileState = {
    databaseId: data.syncData.metadataProfiles.databaseId,
    profileName: data.syncData.metadataProfiles.profileName,
  };
  let metadataProfileTrigger: SyncTrigger = data.syncData.metadataProfiles.trigger;
  let metadataProfileCron: string = data.syncData.metadataProfiles.cron || '0 * * * *';
  $: qualityProfiles = filterQualityProfileState(data.databases, qualityProfileState);
  $: delayProfilesPreviewConfig = { ...delayProfileState };
  $: mediaManagementPreviewConfig = { ...mediaManagementState };
  $: metadataProfilePreviewConfig = { ...metadataProfileState };

  // Track dirty state from each component
  let qualityProfilesDirty = false;
  let delayProfilesDirty = false;
  let mediaManagementDirty = false;
  let metadataProfilesDirty = false;
  let qualityProfilesPreviewEnabled = false;
  let delayProfilesPreviewEnabled = false;
  let mediaManagementPreviewEnabled = false;
  let metadataProfilesPreviewEnabled = false;
  let hasTrashNaming = false;
  let hasTrashQualityDefinitions = false;

  let metadataProfileSaving = false;
  let metadataProfileSyncing = false;
  let metadataProfileSavedState = JSON.stringify({
    state: metadataProfileState,
    trigger: metadataProfileTrigger,
    cronExpression: metadataProfileCron,
  });

  // Initialize dirty tracking on mount. The page mounts this editor inside `{#key data.instance.id}`, so
  // switching instances (same route, new `[id]`) remounts it: every form field, child save baseline and
  // the dirty store are rebuilt from the new instance's data instead of carrying over the previous one.
  onMount(() => {
    initEdit({ anyDirty: false });
    return () => clear();
  });

  // Sync combined dirty state to global dirty store for DirtyModal
  $: anyDirty = qualityProfilesDirty || delayProfilesDirty || mediaManagementDirty || metadataProfilesDirty;
  $: update('anyDirty', anyDirty);

  $: metadataProfileSelectionKey =
    metadataProfileState.databaseId !== null && metadataProfileState.profileName
      ? `${metadataProfileState.databaseId}-${metadataProfileState.profileName}`
      : null;
  $: metadataProfileCurrentState = JSON.stringify({
    state: metadataProfileState,
    trigger: metadataProfileTrigger,
    cronExpression: metadataProfileCron,
  });
  $: metadataProfilesDirty = metadataProfilesSupported && metadataProfileCurrentState !== metadataProfileSavedState;
  $: {
    if (data.hasPrunableMetadataProfiles) {
      // A deselected profile is only removed through a reviewed preview, so keep it reachable.
      metadataProfilesPreviewEnabled = true;
    } else if (!metadataProfileSelectionKey) {
      metadataProfilesPreviewEnabled = false;
    } else if (metadataProfilesDirty) {
      metadataProfilesPreviewEnabled = true;
    } else {
      metadataProfilesPreviewEnabled = data.syncData.metadataProfiles.lastSyncedAt === null;
    }
  }

  // Validation: Quality profiles require both media management AND delay profiles (saved, not dirty)
  $: hasQualityProfilesSelected = Object.values(qualityProfiles.available).some((db) =>
    Object.values(db).some((selected) => selected)
  );

  $: hasMediaManagement =
    // Naming: PCD or TRaSH
    ((typeof mediaManagementState.namingDatabaseId === 'number' &&
      typeof mediaManagementState.namingConfigName === 'string') ||
      hasTrashNaming) &&
    // Quality Definitions: PCD or TRaSH
    ((typeof mediaManagementState.qualityDefinitionsDatabaseId === 'number' &&
      typeof mediaManagementState.qualityDefinitionsConfigName === 'string') ||
      hasTrashQualityDefinitions) &&
    // Media Settings: PCD only
    typeof mediaManagementState.mediaSettingsDatabaseId === 'number' &&
    typeof mediaManagementState.mediaSettingsConfigName === 'string';

  $: hasDelayProfile =
    typeof delayProfileState.databaseId === 'number' && typeof delayProfileState.profileName === 'string';

  $: qualityProfilesCanSave =
    !hasQualityProfilesSelected ||
    (hasMediaManagement && !mediaManagementDirty && hasDelayProfile && !delayProfilesDirty);

  function isMetadataProfileSelected(databaseId: number, profileName: string): boolean {
    return metadataProfileSelectionKey === `${databaseId}-${profileName}`;
  }

  function setMetadataProfile(databaseId: number, profileName: string, checked: boolean) {
    if (checked) {
      metadataProfileState = { databaseId, profileName };
      return;
    }

    if (isMetadataProfileSelected(databaseId, profileName)) {
      metadataProfileState = { databaseId: null, profileName: null };
    }
  }

  function getSectionActions(): SyncSectionActions | null {
    switch (activePreviewSection) {
      case 'qualityProfiles':
        return qualityProfilesSection;
      case 'delayProfiles':
        return delayProfilesSection;
      case 'mediaManagement':
        return mediaManagementSection;
      case 'metadataProfiles':
        return {
          saveSection: handleMetadataProfileSave,
          syncSection: handleMetadataProfileSync,
        };
      default:
        return null;
    }
  }

  function handlePreviewGenerated(section: SyncPreviewSection, event: CustomEvent<{ id: string; summary?: unknown }>) {
    previewState = {
      previewId: event.detail.id,
      status: 'ready',
      summary: parsePreviewSummary(event.detail.summary),
      error: null,
      recoveryAction: null,
    };
    activePreviewSection = section;
    showPreviewModal = true;
  }

  function handlePreviewError(event: CustomEvent<{ message: string }>) {
    alertStore.add('error', event.detail.message);
  }

  async function handlePreviewSave() {
    const actions = getSectionActions();
    if (!actions || isPreviewSectionActioning) return;

    isPreviewSectionActioning = true;
    try {
      await actions.saveSection();
    } finally {
      isPreviewSectionActioning = false;
    }
  }

  async function handlePreviewSaveAndSync() {
    const actions = getSectionActions();
    if (!actions || isPreviewSectionActioning) return;

    isPreviewSectionActioning = true;
    try {
      const saved = await actions.saveSection();
      if (saved) {
        await actions.syncSection();
      }
    } finally {
      isPreviewSectionActioning = false;
    }
  }

  $: canPreviewAction =
    activePreviewSection !== null &&
    getSectionActions() !== null &&
    (activePreviewSection !== 'qualityProfiles' || qualityProfilesCanSave);

  // Build warning message showing all missing requirements
  $: qualityProfilesWarning = (() => {
    if (!hasQualityProfilesSelected) return null;

    const issues: string[] = [];

    if (!hasMediaManagement) {
      issues.push('media management settings (configure above)');
    } else if (mediaManagementDirty) {
      issues.push('media management settings to be saved');
    }

    if (!hasDelayProfile) {
      issues.push('a delay profile (configure below)');
    } else if (delayProfilesDirty) {
      issues.push('delay profile settings to be saved');
    }

    if (issues.length === 0) return null;
    return `Quality profiles require ${issues.join(' and ')}.`;
  })();

  async function handleMetadataProfileSave(): Promise<boolean> {
    if (!metadataProfilesSupported) {
      alertStore.add('error', 'Metadata profile sync is only available for Lidarr instances');
      return false;
    }

    metadataProfileSaving = true;
    try {
      const formData = new FormData();
      formData.set('databaseId', metadataProfileState.databaseId?.toString() ?? '');
      formData.set('profileName', metadataProfileState.profileName ?? '');
      formData.set('trigger', metadataProfileTrigger);
      formData.set('cron', metadataProfileCron);

      const result = await submitFormAction(
        'saveMetadataProfiles',
        formData,
        'Failed to save metadata profiles sync config'
      );

      if (result.ok) {
        alertStore.add('success', 'Metadata profiles sync config saved');
        metadataProfileSavedState = JSON.stringify({
          state: metadataProfileState,
          trigger: metadataProfileTrigger,
          cronExpression: metadataProfileCron,
        });
        await invalidateAll().catch(() => undefined);
        return true;
      }
      alertStore.add('error', result.message);
      return false;
    } catch {
      alertStore.add('error', 'Failed to save metadata profiles sync config');
      return false;
    } finally {
      metadataProfileSaving = false;
    }
  }

  async function handleMetadataProfileSync() {
    if (!metadataProfilesSupported) {
      alertStore.add('error', 'Metadata profile sync is only available for Lidarr instances');
      return;
    }

    metadataProfileSyncing = true;
    try {
      const result = await submitFormAction('syncMetadataProfiles', new FormData(), 'Sync failed');

      if (result.ok) {
        alertStore.add('info', typeof result.data.message === 'string' ? result.data.message : 'Sync queued');
        await invalidateAll().catch(() => undefined);
      } else {
        alertStore.add('error', result.message);
      }
    } catch {
      alertStore.add('error', 'Sync failed');
    } finally {
      metadataProfileSyncing = false;
    }
  }
</script>

<svelte:head>
  <title>{data.instance.name} - Sync - Praxrr</title>
</svelte:head>

<div class="mt-6 space-y-6 pb-32">
  <!-- Header -->
  <StickyCard position="top">
    <svelte:fragment slot="left">
      <h1 class="text-neutral-900 dark:text-neutral-50">Sync Configuration</h1>
      <p class="text-neutral-600 dark:text-neutral-400">
        Configure which profiles and settings to sync to this instance.
      </p>
    </svelte:fragment>
    <svelte:fragment slot="right">
      <Button text="How it works" icon={Info} on:click={() => (showInfoModal = true)} />
    </svelte:fragment>
  </StickyCard>

  <MediaManagement
    bind:this={mediaManagementSection}
    databases={data.databases}
    trashGuideSources={data.trashGuideMediaManagementBySource}
    bind:state={mediaManagementState}
    bind:syncTrigger={mediaManagementTrigger}
    bind:cronExpression={mediaManagementCron}
    bind:isDirty={mediaManagementDirty}
    bind:hasTrashNaming
    bind:hasTrashQualityDefinitions
    lastSyncedAt={data.syncData.mediaManagement.lastSyncedAt ?? null}
    liveStatus={toSectionLiveStatus(data.sectionStatus?.mediaManagement)}
    previewConfig={mediaManagementPreviewConfig}
    previewSection="mediaManagement"
    bind:previewEnabled={mediaManagementPreviewEnabled}
    on:previewGenerated={(event) => handlePreviewGenerated('mediaManagement', event)}
    on:previewError={handlePreviewError}
  />
  <QualityProfiles
    bind:this={qualityProfilesSection}
    databases={data.databases}
    trashGuideSources={data.trashGuideQualityProfilesBySource}
    bind:state={qualityProfileState}
    availableState={qualityProfiles.available}
    hasUnavailableSelections={qualityProfiles.hasUnavailableSelections}
    bind:syncTrigger={qualityProfileTrigger}
    bind:cronExpression={qualityProfileCron}
    bind:isDirty={qualityProfilesDirty}
    canSave={qualityProfilesCanSave}
    warning={qualityProfilesWarning}
    lastSyncedAt={data.syncData.qualityProfiles.config.lastSyncedAt ?? null}
    liveStatus={toSectionLiveStatus(data.sectionStatus?.qualityProfiles)}
    previewConfig={qualityProfiles.available}
    previewSection="qualityProfiles"
    bind:previewEnabled={qualityProfilesPreviewEnabled}
    on:previewGenerated={(event) => handlePreviewGenerated('qualityProfiles', event)}
    on:previewError={handlePreviewError}
  />
  <DelayProfiles
    bind:this={delayProfilesSection}
    databases={data.databases}
    bind:state={delayProfileState}
    bind:syncTrigger={delayProfileTrigger}
    bind:cronExpression={delayProfileCron}
    bind:isDirty={delayProfilesDirty}
    lastSyncedAt={data.syncData.delayProfiles.lastSyncedAt ?? null}
    liveStatus={toSectionLiveStatus(data.sectionStatus?.delayProfiles)}
    previewConfig={delayProfilesPreviewConfig}
    previewSection="delayProfiles"
    bind:previewEnabled={delayProfilesPreviewEnabled}
    on:previewGenerated={(event) => handlePreviewGenerated('delayProfiles', event)}
    on:previewError={handlePreviewError}
  />

  {#if metadataProfilesSupported}
    <div class="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
      <div class="border-b border-neutral-200 px-6 py-4 dark:border-neutral-800">
        <h2 class="text-xl font-semibold text-neutral-900 dark:text-neutral-50">Metadata Profiles</h2>
        <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
          Select metadata profiles to sync to this instance
        </p>
      </div>

      <div class="p-6">
        {#if data.databases.length === 0}
          <p class="text-sm text-neutral-500 dark:text-neutral-400">No databases configured</p>
        {:else}
          <div class="space-y-6">
            {#each data.databases as database (database.id)}
              <div class="space-y-3">
                <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                  {database.name}
                </h3>

                {#if database.metadataProfiles.length === 0}
                  <p class="text-sm text-neutral-500 dark:text-neutral-400">No metadata profiles</p>
                {:else}
                  <div class="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
                    {#each database.metadataProfiles as profile (profile.name)}
                      <Toggle
                        checked={isMetadataProfileSelected(database.id, profile.name)}
                        label={profile.name}
                        ariaLabel={`Toggle metadata profile ${profile.name} from ${database.name}`}
                        on:change={(e) => setMetadataProfile(database.id, profile.name, e.detail)}
                      />
                    {/each}
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </div>

      <SyncFooter
        bind:syncTrigger={metadataProfileTrigger}
        bind:cronExpression={metadataProfileCron}
        saving={metadataProfileSaving}
        syncing={metadataProfileSyncing}
        isDirty={metadataProfilesDirty}
        liveStatus={toSectionLiveStatus(data.sectionStatus?.metadataProfiles)}
        previewConfig={metadataProfilePreviewConfig}
        previewEnabled={metadataProfilesPreviewEnabled}
        previewSection="metadataProfiles"
        on:previewGenerated={(event) => handlePreviewGenerated('metadataProfiles', event)}
        on:previewError={handlePreviewError}
        on:save={handleMetadataProfileSave}
        on:sync={handleMetadataProfileSync}
      />
    </div>
  {/if}
</div>

<InfoModal bind:open={showPreviewModal} header="Sync Preview" maxWidth="min(60vw, 1200px)" maxHeight="60vh">
  <SyncPreviewPanel {previewState} instanceName={data.instance.name} focusSection={activePreviewSection} />

  <SyncPreviewQuickActions
    {isPreviewSectionActioning}
    {canPreviewAction}
    on:save={handlePreviewSave}
    on:saveAndSync={handlePreviewSaveAndSync}
  />
</InfoModal>

<InfoModal bind:open={showInfoModal} header="How Sync Works">
  <SyncHowItWorks />
</InfoModal>
