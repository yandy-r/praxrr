<script lang="ts">
  import { createEventDispatcher } from 'svelte';

  export let loadError: string | null;

  const dispatch = createEventDispatcher<{ retry: void }>();
</script>

{#if loadError}
  <div
    class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-900/20 dark:text-red-200"
  >
    <span>{loadError}</span>
    <button
      type="button"
      class="rounded-lg border border-red-400 px-3 py-1 text-xs font-medium text-red-900 hover:bg-red-100 dark:border-red-700 dark:text-red-200 dark:hover:bg-red-900/40"
      on:click={() => dispatch('retry')}
    >
      Retry
    </button>
  </div>
{:else}
  <div
    class="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400"
  >
    Loading drift detail…
  </div>
{/if}
