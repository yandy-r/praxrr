<script lang="ts">
  import Badge from '#ui/badge/Badge.svelte';
  import type { Test } from '../testingPageHelpers.ts';

  export let row: Test;
</script>

{#if row.parsed}
  <details class="mt-4">
    <summary
      class="cursor-pointer text-xs font-semibold tracking-wider text-neutral-500 uppercase hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
    >
      Parsed Values
    </summary>
    <div class="mt-2 flex flex-wrap gap-2">
      <div class="flex items-center gap-1.5">
        <span class="text-xs text-neutral-500 dark:text-neutral-400">Source:</span>
        <Badge variant="neutral" size="md">{row.parsed.source}</Badge>
      </div>
      <div class="flex items-center gap-1.5">
        <span class="text-xs text-neutral-500 dark:text-neutral-400">Resolution:</span>
        <Badge variant="neutral" size="md">{row.parsed.resolution}</Badge>
      </div>
      <div class="flex items-center gap-1.5">
        <span class="text-xs text-neutral-500 dark:text-neutral-400">Modifier:</span>
        <Badge variant="neutral" size="md">{row.parsed.modifier}</Badge>
      </div>
      <div class="flex items-center gap-1.5">
        <span class="text-xs text-neutral-500 dark:text-neutral-400">Languages:</span>
        <Badge variant="neutral" size="md">
          {row.parsed.languages.length > 0 ? row.parsed.languages.join(', ') : 'None'}
        </Badge>
      </div>
      {#if row.parsed.releaseGroup}
        <div class="flex items-center gap-1.5">
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Release Group:</span>
          <Badge variant="neutral" size="md">{row.parsed.releaseGroup}</Badge>
        </div>
      {/if}
      {#if row.parsed.year}
        <div class="flex items-center gap-1.5">
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Year:</span>
          <Badge variant="neutral" size="md">{row.parsed.year}</Badge>
        </div>
      {/if}
      {#if row.parsed.edition}
        <div class="flex items-center gap-1.5">
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Edition:</span>
          <Badge variant="neutral" size="md">{row.parsed.edition}</Badge>
        </div>
      {/if}
      {#if row.parsed.releaseType}
        <div class="flex items-center gap-1.5">
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Release Type:</span>
          <Badge variant="neutral" size="md">{row.parsed.releaseType}</Badge>
        </div>
      {/if}
    </div>
  </details>
{/if}
