<script lang="ts">
  import { update } from '#lib/client/stores/dirty.ts';
  import DropdownSelect from '#ui/dropdown/DropdownSelect.svelte';
  import { typeOptions } from './instanceFormHelpers.ts';

  export let mode: 'create' | 'edit';
  export let type: string;
  export let lockCoreFields: boolean;
  export let unsupportedWorkflowMessage: string;
  export let unsupportedSyncMessage: string;
</script>

<div class="space-y-2">
  <span class="block text-sm font-medium text-neutral-900 dark:text-neutral-100">
    Type{#if mode === 'create'}<span class="text-red-500">*</span>{/if}
  </span>
  {#if mode === 'edit'}
    <p class="text-xs text-neutral-500 dark:text-neutral-400">Type cannot be changed after creation</p>
  {/if}
  <DropdownSelect
    value={type}
    options={typeOptions}
    placeholder="Select type..."
    disabled={mode === 'edit' || lockCoreFields}
    on:change={(e) => update('type', e.detail)}
  />
  {#if unsupportedWorkflowMessage}
    <p class="text-xs text-amber-600 dark:text-amber-400" role="status">
      {unsupportedWorkflowMessage}
    </p>
  {/if}
  {#if unsupportedSyncMessage}
    <p class="text-xs text-amber-600 dark:text-amber-400" role="status">
      {unsupportedSyncMessage}
    </p>
  {/if}
</div>
