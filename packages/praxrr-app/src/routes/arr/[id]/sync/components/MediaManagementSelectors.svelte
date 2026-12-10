<script lang="ts">
  import SearchDropdown from '#ui/form/SearchDropdown.svelte';
  import type { SelectionOption } from './mediaManagementSection.ts';

  export let namingOptions: SelectionOption[];
  export let namingValue: string;
  export let qualityDefinitionsOptions: SelectionOption[];
  export let qualityDefinitionsValue: string;
  export let mediaSettingsOptions: SelectionOption[];
  export let mediaSettingsValue: string;
  export let selectNaming: (value: string) => void;
  export let selectQuality: (value: string) => void;
  export let selectMedia: (value: string) => void;
</script>

<div class="p-6">
  <div class="grid gap-6 sm:grid-cols-3">
    <!-- Naming -->
    <SearchDropdown
      label="Naming"
      hideLabel={false}
      fullWidth
      options={namingOptions}
      value={namingValue}
      placeholder={namingOptions.length === 0 ? 'No naming configs available' : 'Select naming config...'}
      disabled={namingOptions.length === 0}
      description="Choose the naming config to sync. Clear to unset."
      on:change={(e) => selectNaming(e.detail)}
    />

    <!-- Quality Definitions -->
    <SearchDropdown
      label="Quality Definitions"
      hideLabel={false}
      fullWidth
      options={qualityDefinitionsOptions}
      value={qualityDefinitionsValue}
      placeholder={qualityDefinitionsOptions.length === 0
        ? 'No quality definitions configs available'
        : 'Select quality definitions config...'}
      disabled={qualityDefinitionsOptions.length === 0}
      description="Choose the quality definitions config to sync. Clear to unset."
      on:change={(e) => selectQuality(e.detail)}
    />

    <!-- Media Settings -->
    <SearchDropdown
      label="Media Settings"
      hideLabel={false}
      fullWidth
      options={mediaSettingsOptions}
      value={mediaSettingsValue}
      placeholder={mediaSettingsOptions.length === 0
        ? 'No media settings configs available'
        : 'Select media settings config...'}
      disabled={mediaSettingsOptions.length === 0}
      description="Choose the media settings config to sync. Clear to unset."
      on:change={(e) => selectMedia(e.detail)}
    />
  </div>
</div>
