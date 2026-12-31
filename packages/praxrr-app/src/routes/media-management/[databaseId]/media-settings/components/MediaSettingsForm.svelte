<script lang="ts">
  import { page } from '#stores/page.ts';
  import EntityFormShell from '#ui/form/EntityFormShell.svelte';
  import FormInput from '#ui/form/FormInput.svelte';
  import Toggle from '#ui/toggle/Toggle.svelte';
  import DisclosureSection from '#ui/form/DisclosureSection.svelte';
  import { current, initEdit, initCreate, update } from '#lib/client/stores/dirty.ts';
  import type { RadarrMediaSettingsRow } from '#shared/pcd/display.ts';
  import type { ArrType } from '#shared/pcd/types.ts';
  import { PROPERS_REPACKS_OPTIONS, type PropersRepacks } from '#shared/pcd/mediaManagement.ts';
  import {
    MM_NAMING,
    MM_FOLDER_MANAGEMENT,
    MM_IMPORTING,
    type SectionModeMap,
  } from '#shared/disclosure/sectionKeys.ts';

  interface RadarrMediaSettingsRowFormData {
    name: string;
    propersRepacks: PropersRepacks;
    enableMediaInfo: boolean;
    [key: string]: unknown;
  }

  export let mode: 'create' | 'edit';
  export let arrType: ArrType;
  export let databaseName: string;
  export let canWriteToBase: boolean = false;
  export let actionUrl: string = '';
  export let initialData: RadarrMediaSettingsRow | null;

  const defaults: RadarrMediaSettingsRowFormData = {
    name: '',
    propersRepacks: 'doNotPrefer',
    enableMediaInfo: true,
  };

  $: sectionModes = ($page.data.mediaSettingsSectionModes ?? {}) as SectionModeMap;

  function mapToFormData(data: RadarrMediaSettingsRow | null): RadarrMediaSettingsRowFormData {
    if (!data) return defaults;
    return {
      name: data.name,
      propersRepacks: data.propers_repacks,
      enableMediaInfo: data.enable_media_info,
    };
  }

  if (mode === 'create') {
    initCreate(mapToFormData(initialData));
  } else {
    initEdit(mapToFormData(initialData));
  }

  $: formData = $current as RadarrMediaSettingsRowFormData;

  const arrTypeLabelMap: Record<ArrType, string> = {
    radarr: 'Radarr',
    sonarr: 'Sonarr',
    lidarr: 'Lidarr',
    all: 'All Apps',
  };

  $: arrLabel = arrTypeLabelMap[arrType];
  $: title = mode === 'create' ? `New ${arrLabel} Media Settings` : `Edit ${arrLabel} Media Settings`;
  $: description =
    mode === 'create'
      ? `Create a new ${arrLabel} media settings configuration for ${databaseName}`
      : `Update ${arrLabel} media settings configuration`;
  $: isValid = formData.name.trim() !== '';
</script>

<EntityFormShell
  {mode}
  {title}
  {description}
  headingLevel="h1"
  {canWriteToBase}
  {actionUrl}
  {isValid}
  detachedForm={true}
  submitText={mode === 'create' ? 'Create' : 'Save'}
  savingText="Saving..."
  saveSuccessMessage={mode === 'create' ? 'Media settings created!' : 'Media settings updated!'}
  deleteSuccessMessage="Media settings deleted"
  deleteErrorMessage="Operation failed"
  deleteModalHeader={`Delete ${arrLabel} media settings`}
  deleteModalMessage={`This will remove this ${arrLabel.toLowerCase()} media settings configuration and write a delete op. You can recreate it later if needed.`}
>
  <svelte:fragment slot="hidden-fields">
    <input type="hidden" name="arrType" value={arrType} />
    <input type="hidden" name="name" value={formData.name} />
    <input type="hidden" name="propersRepacks" value={formData.propersRepacks} />
    <input type="hidden" name="enableMediaInfo" value={formData.enableMediaInfo} />
  </svelte:fragment>

  <div
    class="space-y-6 rounded-xl border border-neutral-300 bg-white p-6 dark:border-neutral-700/60 dark:bg-neutral-800/50"
  >
    <div class="space-y-4">
      <h2 class="text-base font-semibold text-neutral-900 dark:text-neutral-100">Basic Info</h2>
      <FormInput
        label="Name"
        name="name"
        placeholder="e.g., default"
        required
        value={formData.name}
        on:input={(e) => update('name', e.detail)}
      />
    </div>

    <hr class="border-neutral-200 dark:border-neutral-700" />

    <DisclosureSection
      sectionKey={MM_NAMING}
      sectionTitle="Naming"
      sectionHint="Rename token controls and naming strategy options."
      initialMode={sectionModes[MM_NAMING] ?? 'basic'}
    >
      <div slot="advanced" class="space-y-4">
        <h2 class="text-base font-semibold text-neutral-900 dark:text-neutral-100">Propers and Repacks</h2>
        <div class="grid gap-2">
          {#each PROPERS_REPACKS_OPTIONS as option (option.value)}
            <div>
              <Toggle
                label={option.label}
                checked={formData.propersRepacks === option.value}
                on:change={() => update('propersRepacks', option.value)}
              />
              <p class="mt-1 px-3 text-xs text-neutral-500 dark:text-neutral-400">
                {option.description}
              </p>
            </div>
          {/each}
        </div>
      </div>
    </DisclosureSection>

    <DisclosureSection
      sectionKey={MM_FOLDER_MANAGEMENT}
      sectionTitle="Folder Management"
      sectionHint="Folder and organization tuning options."
      initialMode={sectionModes[MM_FOLDER_MANAGEMENT] ?? 'basic'}
    >
      <div slot="advanced" class="space-y-1 text-sm text-neutral-600 dark:text-neutral-400">
        No dedicated folder-management controls are available in this form yet.
      </div>
    </DisclosureSection>

    <DisclosureSection
      sectionKey={MM_IMPORTING}
      sectionTitle="Importing"
      sectionHint="Import behavior toggles and advanced import rules."
      initialMode={sectionModes[MM_IMPORTING] ?? 'basic'}
    >
      <div slot="advanced" class="space-y-4">
        <div>
          <Toggle
            label="Enable Media Info"
            checked={formData.enableMediaInfo}
            on:change={() => update('enableMediaInfo', !formData.enableMediaInfo)}
          />
          <p class="mt-1 px-3 text-xs text-neutral-500 dark:text-neutral-400">
            Scan files to extract media information (codec, resolution, audio tracks, etc.)
          </p>
        </div>
      </div>
    </DisclosureSection>
  </div>
</EntityFormShell>
