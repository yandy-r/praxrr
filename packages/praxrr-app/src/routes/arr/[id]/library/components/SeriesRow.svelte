<script lang="ts">
  import { CircleAlert } from 'lucide-svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import type { SonarrLibraryItem } from '#utils/arr/types.ts';
  import type { Column } from '#ui/table/types.ts';
  import { formatMediaSize, formatShortDate } from '#lib/client/utils/format.ts';

  export let row: SonarrLibraryItem;
  export let column: Column<SonarrLibraryItem>;
</script>

{#if column.key === 'title'}
  <div>
    <div class="font-medium text-neutral-900 dark:text-neutral-50">{row.title}</div>
    {#if row.year}
      <div class="text-xs text-neutral-500 dark:text-neutral-400">{row.year}</div>
    {/if}
  </div>
{:else if column.key === 'qualityProfileName'}
  <div class="group relative inline-flex">
    <Badge variant={row.isPraxrrProfile ? 'accent' : 'warning'} icon={row.isPraxrrProfile ? null : CircleAlert} mono>
      {row.qualityProfileName}
    </Badge>
    {#if !row.isPraxrrProfile}
      <div
        class="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 rounded bg-neutral-800 px-2 py-1 text-xs whitespace-nowrap text-white opacity-0 group-hover:opacity-100 dark:bg-neutral-700"
      >
        Not managed by Praxrr
      </div>
    {/if}
  </div>
{:else if column.key === 'episodes'}
  <Badge variant={row.episodeFileCount === row.episodeCount ? 'success' : 'neutral'} mono>
    {row.episodeFileCount}/{row.episodeCount}
  </Badge>
{:else if column.key === 'sizeOnDisk'}
  <Badge variant="neutral" mono>{formatMediaSize(row.sizeOnDisk || null, '-')}</Badge>
{:else if column.key === 'dateAdded'}
  <Badge variant="neutral" mono>{formatShortDate(row.dateAdded, '-')}</Badge>
{/if}
