<script lang="ts">
  import { Save, Trash2, Eraser, Link } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';
  import StickyCard from '#ui/card/StickyCard.svelte';

  export let mode: 'create' | 'edit';
  export let title: string;
  export let description: string;
  export let saving: boolean;
  export let deleting: boolean;
  export let canDelete: boolean;
  export let canSubmit: boolean;
  export let onDelete: () => void;
  export let onCleanup: () => void;
  export let onAdopt: () => void;
  export let onSave: () => void;
</script>

<StickyCard position="top">
  <svelte:fragment slot="left">
    <h1 class="text-neutral-900 dark:text-neutral-50">{title}</h1>
    <p class="text-neutral-600 dark:text-neutral-400">{description}</p>
  </svelte:fragment>
  <svelte:fragment slot="right">
    {#if mode === 'edit'}
      <Button
        text="Delete"
        icon={Trash2}
        iconColor="text-red-600 dark:text-red-400"
        disabled={saving || deleting || !canDelete}
        on:click={onDelete}
      />
      <Button
        text="Cleanup"
        icon={Eraser}
        iconColor="text-amber-600 dark:text-amber-400"
        disabled={saving || deleting}
        on:click={onCleanup}
      />
      <Button
        text="Adopt"
        icon={Link}
        iconColor="text-emerald-600 dark:text-emerald-400"
        disabled={saving || deleting}
        on:click={onAdopt}
      />
    {/if}
    <Button
      text={saving ? 'Saving...' : 'Save'}
      icon={Save}
      iconColor="text-blue-600 dark:text-blue-400"
      disabled={saving || !canSubmit}
      on:click={onSave}
    />
  </svelte:fragment>
</StickyCard>
