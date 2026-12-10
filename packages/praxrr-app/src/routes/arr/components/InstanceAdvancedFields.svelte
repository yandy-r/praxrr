<script lang="ts">
  import { update } from '#lib/client/stores/dirty.ts';
  import FormInput from '#ui/form/FormInput.svelte';
  import TagInput from '#ui/form/TagInput.svelte';

  export let externalUrl: string;
  export let externalUrlPlaceholder: string;
  export let externalUrlValidationError: string;
  export let tags: string[];
</script>

<div class="space-y-4">
  <!-- External URL -->
  <div class="space-y-2">
    <FormInput
      label="External URL (optional)"
      name="external_url"
      type="url"
      value={externalUrl}
      placeholder={externalUrlPlaceholder}
      description="Used for Open in links. API calls still use URL."
      on:input={(e) => update('externalUrl', e.detail)}
    />
    {#if externalUrlValidationError}
      <p class="text-xs text-red-600 dark:text-red-400" role="status">{externalUrlValidationError}</p>
    {/if}
  </div>
  <!-- Tags Row -->
  <div class="space-y-2">
    <span class="block text-sm font-medium text-neutral-900 dark:text-neutral-100"> Tags </span>
    <p class="text-xs text-neutral-500 dark:text-neutral-400">Press Enter to add a tag, Backspace to remove</p>
    <TagInput {tags} onchange={(newTags) => update('tags', JSON.stringify(newTags))} />
  </div>
</div>
