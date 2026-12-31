<script lang="ts">
  import { page } from '#stores/page.ts';
  import { get } from 'svelte/store';
  import EntityFormShell from '#ui/form/EntityFormShell.svelte';
  import Button from '#ui/button/Button.svelte';
  import InfoModal from '#ui/modal/InfoModal.svelte';
  import FormInput from '#ui/form/FormInput.svelte';
  import Toggle from '#ui/toggle/Toggle.svelte';
  import { Info } from 'lucide-svelte';
  import { current, initEdit, initCreate, update } from '#lib/client/stores/dirty.ts';
  import type { SonarrNamingRow } from '#shared/pcd/display.ts';
  import { getArrAppMetadata } from '#shared/arr/capabilities.ts';
  import type { ArrAppType } from '#shared/pcd/types.ts';
  import {
    SONARR_COLON_REPLACEMENT_OPTIONS,
    MULTI_EPISODE_STYLE_OPTIONS,
    type SonarrColonReplacementFormat,
    type MultiEpisodeStyle,
  } from '#shared/pcd/mediaManagement.ts';
  import { resolveSonarrFormat, getSonarrTokenCategories } from '#shared/pcd/namingTokens.ts';
  import NamingPreview from './NamingPreview.svelte';
  import TokenAutocomplete from './TokenAutocomplete.svelte';

  interface SonarrNamingFormData {
    name: string;
    rename: boolean;
    standardEpisodeFormat: string;
    dailyEpisodeFormat: string;
    animeEpisodeFormat: string;
    seriesFolderFormat: string;
    seasonFolderFormat: string;
    replaceIllegalCharacters: boolean;
    colonReplacementFormat: SonarrColonReplacementFormat;
    customColonReplacementFormat: string;
    multiEpisodeStyle: MultiEpisodeStyle;
    [key: string]: unknown;
  }

  export let mode: 'create' | 'edit';
  export let databaseName: string;
  export let canWriteToBase: boolean = false;
  export let actionUrl: string = '';
  export let initialData: SonarrNamingRow;

  const inferArrTypeFromRoute = (): ArrAppType => {
    const pathname = get(page).url.pathname;
    if (pathname.includes('/naming/lidarr/')) {
      return 'lidarr';
    }
    if (pathname.includes('/naming/sonarr/')) {
      return 'sonarr';
    }
    if (pathname.includes('/naming/radarr/')) {
      return 'radarr';
    }
    return 'sonarr';
  };

  export let arrType: ArrAppType = inferArrTypeFromRoute();

  function mapToFormData(data: SonarrNamingRow): SonarrNamingFormData {
    return {
      name: data.name,
      rename: data.rename,
      standardEpisodeFormat: data.standard_episode_format,
      dailyEpisodeFormat: data.daily_episode_format,
      animeEpisodeFormat: data.anime_episode_format,
      seriesFolderFormat: data.series_folder_format,
      seasonFolderFormat: data.season_folder_format,
      replaceIllegalCharacters: data.replace_illegal_characters,
      colonReplacementFormat: data.colon_replacement_format,
      customColonReplacementFormat: data.custom_colon_replacement_format || '',
      multiEpisodeStyle: data.multi_episode_style,
    };
  }

  if (mode === 'create') {
    initCreate(mapToFormData(initialData));
  } else {
    initEdit(mapToFormData(initialData));
  }

  $: formData = $current as SonarrNamingFormData;

  let showInfoModal = false;
  let appLabel = 'Sonarr';
  let standardEpisodeFormatInput: HTMLInputElement | HTMLTextAreaElement | null = null;
  let dailyEpisodeFormatInput: HTMLInputElement | HTMLTextAreaElement | null = null;
  let animeEpisodeFormatInput: HTMLInputElement | HTMLTextAreaElement | null = null;
  let seriesFolderFormatInput: HTMLInputElement | HTMLTextAreaElement | null = null;
  let seasonFolderFormatInput: HTMLInputElement | HTMLTextAreaElement | null = null;

  const sonarrTokenCategories = getSonarrTokenCategories();

  $: appLabel = getArrAppMetadata(arrType).label;
  $: title = mode === 'create' ? `New ${appLabel} Naming Config` : `Edit ${appLabel} Naming Config`;
  $: description =
    mode === 'create'
      ? `Create a new ${appLabel.toLowerCase()} naming configuration for ${databaseName}`
      : `Update ${appLabel.toLowerCase()} naming configuration`;
  $: isValid = formData.name.trim() !== '';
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
  deleteModalHeader={`Delete ${appLabel} naming config`}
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
    <input type="hidden" name="arrType" value={arrType} />
    <input type="hidden" name="name" value={formData.name} />
    <input type="hidden" name="rename" value={formData.rename} />
    <input type="hidden" name="standardEpisodeFormat" value={formData.standardEpisodeFormat} />
    <input type="hidden" name="dailyEpisodeFormat" value={formData.dailyEpisodeFormat} />
    <input type="hidden" name="animeEpisodeFormat" value={formData.animeEpisodeFormat} />
    <input type="hidden" name="seriesFolderFormat" value={formData.seriesFolderFormat} />
    <input type="hidden" name="seasonFolderFormat" value={formData.seasonFolderFormat} />
    <input type="hidden" name="replaceIllegalCharacters" value={formData.replaceIllegalCharacters} />
    <input type="hidden" name="colonReplacementFormat" value={formData.colonReplacementFormat} />
    <input type="hidden" name="customColonReplacementFormat" value={formData.customColonReplacementFormat} />
    <input type="hidden" name="multiEpisodeStyle" value={formData.multiEpisodeStyle} />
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
          label="Rename Episodes"
          ariaLabel="Rename Episodes"
          color={formData.rename ? 'green' : 'neutral'}
          on:change={(e) => update('rename', e.detail)}
        />
        <p class="text-xs text-neutral-500 dark:text-neutral-400">Rename episode files to match the naming format</p>
      </div>
    </div>

    {#if formData.rename}
      <hr class="border-neutral-200 dark:border-neutral-700" />

      <div class="space-y-4">
        <h2 class="text-base font-semibold text-neutral-900 dark:text-neutral-100">Episode Formats</h2>
        <div>
          <TokenAutocomplete
            label="Standard Episode Format"
            name="standardEpisodeFormat"
            value={formData.standardEpisodeFormat}
            categories={sonarrTokenCategories}
            bind:inputElement={standardEpisodeFormatInput}
            on:input={(e) => update('standardEpisodeFormat', e.detail)}
          />
          <NamingPreview format={formData.standardEpisodeFormat} resolver={resolveSonarrFormat} />
        </div>

        <div>
          <TokenAutocomplete
            label="Daily Episode Format"
            name="dailyEpisodeFormat"
            value={formData.dailyEpisodeFormat}
            categories={sonarrTokenCategories}
            bind:inputElement={dailyEpisodeFormatInput}
            on:input={(e) => update('dailyEpisodeFormat', e.detail)}
          />
          <NamingPreview format={formData.dailyEpisodeFormat} resolver={resolveSonarrFormat} />
        </div>

        <div>
          <TokenAutocomplete
            label="Anime Episode Format"
            name="animeEpisodeFormat"
            value={formData.animeEpisodeFormat}
            categories={sonarrTokenCategories}
            bind:inputElement={animeEpisodeFormatInput}
            on:input={(e) => update('animeEpisodeFormat', e.detail)}
          />
          <NamingPreview format={formData.animeEpisodeFormat} resolver={resolveSonarrFormat} />
        </div>
      </div>

      <hr class="border-neutral-200 dark:border-neutral-700" />

      <div class="space-y-4">
        <h2 class="text-base font-semibold text-neutral-900 dark:text-neutral-100">Folder Formats</h2>
        <div>
          <TokenAutocomplete
            label="Series Folder Format"
            name="seriesFolderFormat"
            value={formData.seriesFolderFormat}
            categories={sonarrTokenCategories}
            bind:inputElement={seriesFolderFormatInput}
            on:input={(e) => update('seriesFolderFormat', e.detail)}
          />
          <NamingPreview format={formData.seriesFolderFormat} resolver={resolveSonarrFormat} />
        </div>

        <div>
          <TokenAutocomplete
            label="Season Folder Format"
            name="seasonFolderFormat"
            value={formData.seasonFolderFormat}
            categories={sonarrTokenCategories}
            bind:inputElement={seasonFolderFormatInput}
            on:input={(e) => update('seasonFolderFormat', e.detail)}
          />
          <NamingPreview format={formData.seasonFolderFormat} resolver={resolveSonarrFormat} />
        </div>
      </div>

      <hr class="border-neutral-200 dark:border-neutral-700" />

      <div class="space-y-4">
        <h2 class="text-base font-semibold text-neutral-900 dark:text-neutral-100">Multi-Episode Style</h2>
        <div class="grid gap-2">
          {#each MULTI_EPISODE_STYLE_OPTIONS as option (option.value)}
            <Toggle
              checked={formData.multiEpisodeStyle === option.value}
              label={option.label}
              ariaLabel={`Set multi-episode style to ${option.label}`}
              on:change={(e) => {
                if (e.detail) update('multiEpisodeStyle', option.value);
              }}
            />
          {/each}
        </div>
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
            Replace characters that are not allowed in file names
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

          {#if showCustomColonInput}
            <FormInput
              label="Custom Replacement"
              name="customColonReplacementFormat"
              value={formData.customColonReplacementFormat}
              placeholder="Enter custom replacement character(s)"
              on:input={(e) => update('customColonReplacementFormat', e.detail)}
            />
          {/if}
        {/if}
      </div>
    {/if}
  </div>
</EntityFormShell>

<InfoModal bind:open={showInfoModal} header={`${appLabel} Naming Configuration`}>
  <div class="space-y-4 text-sm text-neutral-600 dark:text-neutral-400">
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Format Strings</div>
      <p class="mt-1">
        Format strings control how {appLabel.toLowerCase()} names episode files and folders. Use tokens like
        <code class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-xs dark:bg-neutral-800">{'{Series Title}'}</code>
        and
        <code class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-xs dark:bg-neutral-800">
          {'{Episode Title}'}
        </code>
        to build your naming pattern. {appLabel} has separate formats for standard, daily, and anime episodes.
      </p>
    </div>
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Token Autocomplete</div>
      <p class="mt-1">
        Type <code class="rounded bg-neutral-100 px-1 py-0.5 font-mono text-xs dark:bg-neutral-800">{'{'}</code> in any format
        field to open the token picker. Filter by typing, then use arrow keys and Enter or click to insert.
      </p>
    </div>
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Live Preview</div>
      <p class="mt-1">
        A preview line below each format field shows how your pattern resolves with sample data, so you can see the
        result as you type.
      </p>
    </div>
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Multi-Episode Style</div>
      <p class="mt-1">
        Controls how multi-episode files are named. "Extend" appends additional episode numbers (S01E01-E02), while
        other styles use different separator patterns.
      </p>
    </div>
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Character Replacement</div>
      <p class="mt-1">
        When enabled, illegal filesystem characters are replaced automatically. The colon replacement option controls
        how colons specifically are handled. {appLabel} also supports a custom replacement string.
      </p>
    </div>
  </div>
</InfoModal>
