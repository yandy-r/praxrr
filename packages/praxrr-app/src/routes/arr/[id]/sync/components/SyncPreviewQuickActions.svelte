<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { Loader2, RefreshCw, Save } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';

  export let isPreviewSectionActioning: boolean;
  export let canPreviewAction: boolean;

  const dispatch = createEventDispatcher<{
    save: void;
    saveAndSync: void;
  }>();
</script>

<div class="mt-4 flex flex-col gap-2 border-t border-neutral-200 pt-4 dark:border-neutral-700">
  <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">Quick actions</p>
  <div class="flex flex-wrap gap-2">
    <Button
      variant="secondary"
      text={isPreviewSectionActioning ? 'Saving...' : 'Save changes'}
      disabled={!canPreviewAction || isPreviewSectionActioning}
      icon={isPreviewSectionActioning ? Loader2 : Save}
      iconColor={isPreviewSectionActioning
        ? 'text-neutral-600 dark:text-neutral-400 animate-spin'
        : 'text-neutral-700 dark:text-neutral-300'}
      on:click={() => dispatch('save')}
    />
    <Button
      variant="primary"
      text={isPreviewSectionActioning ? 'Saving & syncing...' : 'Save & Sync'}
      disabled={!canPreviewAction || isPreviewSectionActioning}
      icon={isPreviewSectionActioning ? Loader2 : RefreshCw}
      iconColor={isPreviewSectionActioning ? 'text-white animate-spin' : 'text-white'}
      on:click={() => dispatch('saveAndSync')}
    />
  </div>
</div>
