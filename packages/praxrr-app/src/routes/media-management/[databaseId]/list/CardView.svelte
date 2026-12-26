<script lang="ts" generics="T extends ListRow">
  import { SvelteSet } from 'svelte/reactivity';
  import CardGrid from '#ui/card/CardGrid.svelte';
  import Card from '#ui/card/Card.svelte';
  import Label from '#ui/label/Label.svelte';
  import SourceBadge from '#ui/badge/SourceBadge.svelte';
  import LocallyModifiedBadge from '#ui/badge/LocallyModifiedBadge.svelte';
  import { getMediaManagementDisplayName } from '#shared/arr/displayName.ts';
  import type { SourceRef } from '#shared/sources/types.ts';
  import AppBadge from './AppBadge.svelte';
  import RowActions from './RowActions.svelte';
  import { getArrLogo } from './arrLogos.ts';
  import {
    getArrTypeLabel,
    getRowHref,
    getRowKey,
    isEditableRow,
    resolveRowSource,
    type ListDatabase,
    type ListRow,
    type ListTag,
  } from './rows.ts';
  import type { ListSection } from './sections.ts';

  export let section: ListSection;
  export let configs: T[];
  export let currentDatabase: ListDatabase;
  export let sources: SourceRef[] = [];
  export let showSourceBadges = false;
  export let showAppBadge = false;
  export let cardTags: (row: T) => ListTag[] = () => [];

  const labelVariants = { neutral: 'secondary', success: 'success', warning: 'warning' } as const;

  let loadedImages = new SvelteSet<string>();
</script>

<CardGrid columns={1} flush>
  {#each configs as row (getRowKey(row))}
    {@const rowKey = getRowKey(row)}
    {@const arrLabel = getArrTypeLabel(row.arr_type)}
    {@const logo = getArrLogo(row.arr_type)}
    <Card hoverable className="relative">
      <a href={getRowHref(section, row, currentDatabase.id)} aria-label={row.name} class="absolute inset-0 rounded-xl"
      ></a>
      <div class="flex items-center gap-4">
        <!-- Logo + Name -->
        <div class="flex min-w-0 flex-1 items-center gap-3">
          <div class="relative h-10 w-10 flex-shrink-0">
            {#if logo}
              {#if !loadedImages.has(rowKey)}
                <div class="absolute inset-0 animate-pulse rounded-lg bg-neutral-200 dark:bg-neutral-700"></div>
              {/if}
              <img
                src={logo}
                alt="{arrLabel} logo"
                class="h-10 w-10 rounded-lg {loadedImages.has(rowKey) ? 'opacity-100' : 'opacity-0'}"
                on:load={() => loadedImages.add(rowKey)}
              />
            {:else}
              <div
                class="flex h-10 w-10 items-center justify-center rounded-lg bg-neutral-100 text-xs font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-200"
              >
                {arrLabel.charAt(0)}
              </div>
            {/if}
          </div>
          <div class="min-w-0">
            <span class="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {getMediaManagementDisplayName(row.name, row.arr_type, row.sourceType)}
            </span>
            <div class="mt-1 flex flex-wrap items-center gap-1">
              {#if showSourceBadges}
                {@const source = resolveRowSource(row, sources, currentDatabase)}
                <SourceBadge sourceType={source.type} sourceName={source.name} arrType={source.arrType} size="sm" />
              {/if}
              {#if row.locallyModified}
                <LocallyModifiedBadge />
              {/if}
              {#if showAppBadge}
                <AppBadge arrType={row.arr_type} />
              {/if}
              {#each cardTags(row) as tag (tag.text)}
                <Label variant={labelVariants[tag.tone]} size="sm" rounded="md">{tag.text}</Label>
              {/each}
            </div>
          </div>
        </div>

        {#if isEditableRow(row, currentDatabase.id)}
          <div class="relative z-10 flex items-center gap-0.5">
            <RowActions {row} on:clone on:copy on:clipboard on:export />
          </div>
        {/if}
      </div>
    </Card>
  {/each}
</CardGrid>
