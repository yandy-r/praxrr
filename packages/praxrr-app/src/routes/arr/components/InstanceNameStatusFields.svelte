<script lang="ts">
  import { update } from '#lib/client/stores/dirty.ts';
  import FormInput from '#ui/form/FormInput.svelte';
  import DropdownSelect from '#ui/dropdown/DropdownSelect.svelte';
  import Toggle from '#ui/toggle/Toggle.svelte';
  import { enabledOptions } from './instanceFormHelpers.ts';

  export let mode: 'create' | 'edit';
  export let name: string;
  export let enabled: string;
  export let pruneRemovedManaged: boolean;
  export let lockCoreFields: boolean;
</script>

<div class="flex flex-col gap-4 md:flex-row md:items-end">
  <div class="flex-1">
    <FormInput
      label="Name"
      name="name"
      value={name}
      placeholder="e.g., Movies, TV, Music"
      required
      disabled={lockCoreFields}
      on:input={(e) => update('name', e.detail)}
    />
  </div>
  <div class="space-y-1">
    <span class="block text-sm font-medium text-neutral-700 dark:text-neutral-300">Status</span>
    <DropdownSelect value={enabled} options={enabledOptions} on:change={(e) => update('enabled', e.detail)} />
  </div>
</div>
{#if enabled === 'false'}
  <p class="text-xs text-amber-600 dark:text-amber-400">Disabled instances are excluded from sync operations</p>
{/if}
{#if mode === 'edit'}
  <div class="space-y-2">
    <Toggle
      checked={pruneRemovedManaged}
      label="Prune removed managed entities"
      ariaLabel="Prune removed managed entities"
      on:change={(event) => update('pruneRemovedManaged', event.detail)}
    />
    <p class="text-xs text-neutral-500 dark:text-neutral-400">
      When on, reviewed syncs delete custom formats, quality profiles and Lidarr metadata profiles that Praxrr created
      and that are no longer synced. You always see deletions in the preview first. Items you made in Arr are never
      touched.
    </p>
  </div>
{/if}
