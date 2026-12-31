<script lang="ts">
  import EntityFormShell from '#ui/form/EntityFormShell.svelte';
  import Button from '#ui/button/Button.svelte';
  import InfoModal from '#ui/modal/InfoModal.svelte';
  import FormInput from '#ui/form/FormInput.svelte';
  import Toggle from '#ui/toggle/Toggle.svelte';
  import { Info } from 'lucide-svelte';
  import { current, initEdit, initCreate, update } from '#lib/client/stores/dirty.ts';
  import type { LidarrNamingRow } from '#shared/pcd/display.ts';
  import { SONARR_COLON_REPLACEMENT_OPTIONS } from '#shared/pcd/mediaManagement.ts';

  interface LidarrNamingFormData {
    name: string;
    rename: boolean;
    standardTrackFormat: string;
    artistName: string;
    multiDiscTrackFormat: string;
    artistFolderFormat: string;
    replaceIllegalCharacters: boolean;
    colonReplacementFormat: LidarrNamingRow['colon_replacement_format'];
    customColonReplacementFormat: string;
    [key: string]: unknown;
  }

  export let mode: 'create' | 'edit';
  export let databaseName: string;
  export let canWriteToBase: boolean = false;
  export let actionUrl: string = '';
  export let initialData: LidarrNamingRow;

  function mapToFormData(data: LidarrNamingRow): LidarrNamingFormData {
    return {
      name: data.name,
      rename: data.rename,
      standardTrackFormat: data.standard_track_format,
      artistName: data.artist_name,
      multiDiscTrackFormat: data.multi_disc_track_format,
      artistFolderFormat: data.artist_folder_format,
      replaceIllegalCharacters: data.replace_illegal_characters,
      colonReplacementFormat: data.colon_replacement_format,
      customColonReplacementFormat: data.custom_colon_replacement_format || '',
    };
  }

  if (mode === 'create') {
    initCreate(mapToFormData(initialData));
  } else {
    initEdit(mapToFormData(initialData));
  }

  $: formData = $current as LidarrNamingFormData;

  let showInfoModal = false;

  $: title = mode === 'create' ? 'New Lidarr Naming Config' : 'Edit Lidarr Naming Config';
  $: description =
    mode === 'create'
      ? `Create a new Lidarr naming configuration for ${databaseName}`
      : 'Update Lidarr naming configuration';
  $: isValid =
    formData.name.trim() !== '' &&
    formData.standardTrackFormat.trim() !== '' &&
    formData.multiDiscTrackFormat.trim() !== '' &&
    formData.artistFolderFormat.trim() !== '';
  $: showCustomColonInput = formData.colonReplacementFormat === 'custom';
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
  saveSuccessMessage={mode === 'create' ? 'Naming config created!' : 'Naming config updated!'}
  deleteSuccessMessage="Naming config deleted"
  deleteModalHeader="Delete Lidarr naming config"
  deleteModalMessage="This will remove the naming config and write a delete op. You can recreate it later if needed."
>
  <svelte:fragment slot="header-actions">
    <Button
      text="Info"
      icon={Info}
      iconColor="text-blue-600 dark:text-blue-400"
      on:click={() => (showInfoModal = true)}
    />
  </svelte:fragment>

  <svelte:fragment slot="hidden-fields">
    <input type="hidden" name="arrType" value="lidarr" />
    <input type="hidden" name="name" value={formData.name} />
    <input type="hidden" name="rename" value={formData.rename} />
    <input type="hidden" name="standardTrackFormat" value={formData.standardTrackFormat} />
    <input type="hidden" name="artistName" value={formData.artistName} />
    <input type="hidden" name="multiDiscTrackFormat" value={formData.multiDiscTrackFormat} />
    <input type="hidden" name="artistFolderFormat" value={formData.artistFolderFormat} />
    <input type="hidden" name="replaceIllegalCharacters" value={formData.replaceIllegalCharacters} />
    <input type="hidden" name="colonReplacementFormat" value={formData.colonReplacementFormat} />
    <input type="hidden" name="customColonReplacementFormat" value={formData.customColonReplacementFormat} />
  </svelte:fragment>

  <div class="space-y-6 rounded-lg border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900">
    <div class="space-y-4">
      <h2 class="text-base font-semibold text-neutral-900 dark:text-neutral-100">Basic Info</h2>
      <FormInput
        label="Name"
        name="name"
        required
        value={formData.name}
        placeholder="e.g., default"
        on:input={(e) => update('name', e.detail)}
      />

      <div class="space-y-2">
        <Toggle
          checked={formData.rename}
          label="Rename Tracks"
          ariaLabel="Rename Tracks"
          color={formData.rename ? 'green' : 'neutral'}
          on:change={(e) => update('rename', e.detail)}
        />
        <p class="text-xs text-neutral-500 dark:text-neutral-400">Rename track files to match the naming format.</p>
      </div>
    </div>

    {#if formData.rename}
      <hr class="border-neutral-200 dark:border-neutral-700" />

      <div class="space-y-4">
        <h2 class="text-base font-semibold text-neutral-900 dark:text-neutral-100">Naming Formats</h2>
        <FormInput
          label="Standard Track Format"
          name="standardTrackFormat"
          required
          value={formData.standardTrackFormat}
          placeholder={'e.g., {Artist Name} - {Album Type} - {Album Title} - {(Album Disambiguation)}/...'}
          on:input={(e) => update('standardTrackFormat', e.detail)}
        />
        <FormInput
          label="Multi-Disc Track Format"
          name="multiDiscTrackFormat"
          required
          value={formData.multiDiscTrackFormat}
          placeholder={'e.g., {Artist Name} - {Album Type} - {Album Title} - {(Album Disambiguation)}/...'}
          on:input={(e) => update('multiDiscTrackFormat', e.detail)}
        />
        <FormInput
          label="Artist Folder Format"
          name="artistFolderFormat"
          required
          value={formData.artistFolderFormat}
          placeholder={'e.g., {Artist Name} ({Artist MbId})'}
          on:input={(e) => update('artistFolderFormat', e.detail)}
        />
      </div>

      <hr class="border-neutral-200 dark:border-neutral-700" />

      <div class="space-y-4">
        <h2 class="text-base font-semibold text-neutral-900 dark:text-neutral-100">Character Replacement</h2>
        <div class="space-y-2">
          <Toggle
            checked={formData.replaceIllegalCharacters}
            label="Replace Illegal Characters"
            ariaLabel="Replace Illegal Characters"
            color={formData.replaceIllegalCharacters ? 'green' : 'neutral'}
            on:change={(e) => update('replaceIllegalCharacters', e.detail)}
          />
          <p class="text-xs text-neutral-500 dark:text-neutral-400">
            Replace characters not allowed in file and folder names.
          </p>
        </div>

        {#if formData.replaceIllegalCharacters}
          <div>
            <span class="block text-sm font-medium text-neutral-700 dark:text-neutral-300"> Colon Replacement </span>
            <div class="mt-2 grid gap-2">
              {#each SONARR_COLON_REPLACEMENT_OPTIONS as option (option.value)}
                <Toggle
                  checked={formData.colonReplacementFormat === option.value}
                  label={option.label}
                  ariaLabel={`Set colon replacement to ${option.label}`}
                  on:change={(e) => {
                    if (e.detail) update('colonReplacementFormat', option.value);
                  }}
                />
              {/each}
            </div>
          </div>
        {/if}

        {#if showCustomColonInput}
          <FormInput
            label="Custom Colon Replacement"
            name="customColonReplacementFormat"
            value={formData.customColonReplacementFormat}
            placeholder="e.g.,  - "
            on:input={(e) => update('customColonReplacementFormat', e.detail)}
          />
        {/if}
      </div>
    {/if}
  </div>
</EntityFormShell>

<InfoModal bind:open={showInfoModal} header="Lidarr Naming Configuration">
  <div class="space-y-2 text-sm text-neutral-600 dark:text-neutral-400">
    <p>Configure how Lidarr should name tracks and artist folders.</p>
    <p>
      Use formats that match your Lidarr naming policy. These values map to first-class
      <code class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-xs dark:bg-neutral-800">lidarr_naming</code>
      records.
    </p>
  </div>
</InfoModal>
