<script lang="ts">
  import { AlertTriangle } from 'lucide-svelte';

  export let tmdbConfigured: boolean;
  export let databaseName: string;
</script>

<div class="rounded-lg border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-900">
  {#if !tmdbConfigured}
    <div class="flex flex-col items-center gap-2">
      <AlertTriangle size={24} class="text-amber-500" />
      <p class="text-neutral-600 dark:text-neutral-400">
        TMDB API key not configured. <a
          href="/settings/general"
          class="text-accent-600 dark:text-accent-400 hover:underline"
        >
          Configure in Settings
        </a>
      </p>
    </div>
  {:else}
    <p class="text-neutral-600 dark:text-neutral-400">
      No entity tests found for {databaseName}
    </p>
  {/if}
</div>
