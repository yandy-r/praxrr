<script lang="ts">
  // Lidarr album row cell (and its loading skeleton) for the library table.
  import { CircleAlert, Check } from 'lucide-svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import { getLidarrProgressPercent } from '../libraryColumns';
  import type { Column } from '#ui/table/types.ts';
  import type { LidarrLibraryItem } from '#utils/arr/types.ts';
  import { formatMediaSize, formatShortDate } from '#lib/client/utils/format.ts';

  export let row: LidarrLibraryItem;
  export let column: Column<LidarrLibraryItem>;
  export let loading: boolean;
</script>

{#if loading}
  {#if column.key === 'title'}
    <div class="space-y-1.5">
      <div class="h-4 w-36 animate-pulse rounded bg-neutral-200 dark:bg-neutral-700"></div>
      <div class="h-3 w-24 animate-pulse rounded bg-neutral-100 dark:bg-neutral-800"></div>
    </div>
  {:else if column.key === 'qualityProfileName'}
    <div class="h-5 w-20 animate-pulse rounded-full bg-neutral-200 dark:bg-neutral-700"></div>
  {:else if column.key === 'tracks'}
    <div class="h-5 w-14 animate-pulse rounded-full bg-neutral-200 dark:bg-neutral-700"></div>
  {:else if column.key === 'progress'}
    <div class="flex items-center gap-2">
      <div class="h-2 flex-1 animate-pulse rounded-full bg-neutral-200 dark:bg-neutral-700"></div>
      <div class="h-4 w-8 animate-pulse rounded bg-neutral-100 dark:bg-neutral-800"></div>
    </div>
  {:else if column.key === 'sizeOnDisk' || column.key === 'dateAdded'}
    <div class="h-4 w-16 animate-pulse rounded bg-neutral-200 dark:bg-neutral-700"></div>
  {/if}
{:else if column.key === 'title'}
  <div>
    <div class="font-medium text-neutral-900 dark:text-neutral-50">{row.title}</div>
    <div class="text-xs text-neutral-500 dark:text-neutral-400">
      {row.artistName}
      {#if row.year}
        • {row.year}
      {/if}
    </div>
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
{:else if column.key === 'tracks'}
  {@const trackTotal = row.trackCount > 0 ? row.trackCount : row.totalTrackCount}
  <Badge variant={trackTotal > 0 && row.trackFileCount >= trackTotal ? 'success' : 'neutral'} mono>
    {row.trackFileCount}/{trackTotal}
  </Badge>
{:else if column.key === 'progress'}
  {@const progress = Math.max(0, Math.min(getLidarrProgressPercent(row), 100))}
  <div class="flex items-center gap-2">
    <div class="h-2 flex-1 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700">
      <div
        class="h-full rounded-full transition-all {progress >= 100
          ? 'bg-green-500 dark:bg-green-400'
          : 'bg-accent-500 dark:bg-accent-400'}"
        style="width: {progress}%"
      ></div>
    </div>
    {#if progress >= 100}
      <Check size={16} class="flex-shrink-0 text-green-600 dark:text-green-400" />
    {:else}
      <span class="w-10 text-right font-mono text-xs text-neutral-500 dark:text-neutral-400">
        {Math.round(progress)}%
      </span>
    {/if}
  </div>
{:else if column.key === 'sizeOnDisk'}
  <Badge variant="neutral" mono>{formatMediaSize(row.sizeOnDisk || null, '-')}</Badge>
{:else if column.key === 'dateAdded'}
  <Badge variant="neutral" mono>{formatShortDate(row.dateAdded, '-')}</Badge>
{/if}
