<script lang="ts">
  import { Film, Tv } from 'lucide-svelte';
  import type { TestEntity } from '#shared/pcd/display.ts';

  export let entity: TestEntity;
</script>

<div class="flex items-center gap-3 rounded-lg bg-neutral-50 p-3 dark:bg-neutral-800">
  {#if entity.poster_path}
    <img
      src="https://image.tmdb.org/t/p/w92{entity.poster_path}"
      alt={entity.title}
      class="h-16 w-11 rounded object-cover"
    />
  {:else}
    <div class="flex h-16 w-11 items-center justify-center rounded bg-neutral-200 dark:bg-neutral-700">
      {#if entity.type === 'movie'}
        <Film size={20} class="text-neutral-400" />
      {:else}
        <Tv size={20} class="text-neutral-400" />
      {/if}
    </div>
  {/if}
  <div>
    <h3 class="font-medium text-neutral-900 dark:text-neutral-100">{entity.title}</h3>
    <p class="text-sm text-neutral-500 dark:text-neutral-400">
      {entity.type === 'movie' ? 'Movie' : 'TV Series'}
      {#if entity.year}
        • {entity.year}
      {/if}
    </p>
  </div>
</div>
