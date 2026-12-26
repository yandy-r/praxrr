<script lang="ts" generics="T extends ListRow">
  import { Database, Tag } from 'lucide-svelte';
  import Table from '#ui/table/Table.svelte';
  import type { Column } from '#ui/table/types.ts';
  import Badge from '#ui/badge/Badge.svelte';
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
    isEditableRow,
    resolveRowSource,
    type ListDatabase,
    type ListRow,
    type ListTag,
    type TagColumn,
  } from './rows.ts';
  import type { ListSection } from './sections.ts';

  export let section: ListSection;
  export let configs: T[];
  export let currentDatabase: ListDatabase;
  export let sources: SourceRef[] = [];
  export let showSourceBadges = false;
  export let columns: TagColumn<T>[] = [];
  export let showAppBadge = false;
  export let typeTags: (row: T) => ListTag[] = () => [];

  const nameColumn: Column<T> = { key: 'name', header: 'Name', headerIcon: Tag, align: 'left', sortable: true };
  const typeColumn: Column<T> = { key: 'arr_type', header: 'Type', sortable: true };

  $: sourceColumn = {
    key: 'source',
    header: 'Source',
    headerIcon: Database,
    align: 'left',
    width: 'w-40',
    sortable: true,
    sortAccessor: (row) => resolveRowSource(row, sources, currentDatabase).name.toLowerCase(),
  } satisfies Column<T> as Column<T>;
  $: tagColumns = columns.map(({ key, header, headerIcon }): Column<T> => ({ key, header, headerIcon }));
  $: tableColumns = [nameColumn, ...(showSourceBadges ? [sourceColumn] : []), typeColumn, ...tagColumns];

  function getTags(row: T, key: string): ListTag[] {
    return columns.find((column) => column.key === key)?.tags(row) ?? [];
  }

  function getDisplayName(row: T): string {
    return getMediaManagementDisplayName(row.name, row.arr_type, row.sourceType);
  }
</script>

<Table
  columns={tableColumns}
  data={configs}
  rowHref={(row) => getRowHref(section, row, currentDatabase.id)}
  rowLabel={(row) => `${getDisplayName(row)} (${getArrTypeLabel(row.arr_type)})`}
  hoverable={true}
>
  <svelte:fragment slot="cell" let:row let:column>
    {#if column.key === 'name'}
      <div class="flex items-center gap-2">
        <span class="font-medium">{getDisplayName(row)}</span>
        {#if row.locallyModified}
          <LocallyModifiedBadge />
        {/if}
      </div>
    {:else if column.key === 'source'}
      {@const source = resolveRowSource(row, sources, currentDatabase)}
      <SourceBadge sourceType={source.type} sourceName={source.name} arrType={source.arrType} size="sm" />
    {:else if column.key === 'arr_type'}
      {@const arrLabel = getArrTypeLabel(row.arr_type)}
      {@const logo = getArrLogo(row.arr_type)}
      <div class="flex items-center gap-2">
        {#if logo}
          <img src={logo} alt="{arrLabel} logo" class="h-5 w-5" />
        {:else}
          <div
            class="flex h-5 w-5 items-center justify-center rounded bg-neutral-100 text-[10px] font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-200"
          >
            {arrLabel.charAt(0)}
          </div>
        {/if}
        {#if showAppBadge}
          <AppBadge arrType={row.arr_type} />
        {/if}
        {#each typeTags(row) as tag (tag.text)}
          <Badge variant={tag.tone}>{tag.text}</Badge>
        {/each}
      </div>
    {:else}
      {#each getTags(row, column.key) as tag (tag.text)}
        <Badge variant={tag.tone}>{tag.text}</Badge>
      {/each}
    {/if}
  </svelte:fragment>

  <!-- presentation role: stopPropagation wrapper; inner buttons carry the interaction -->
  <svelte:fragment slot="actions" let:row>
    {#if isEditableRow(row, currentDatabase.id)}
      <div role="presentation" class="flex items-center justify-end gap-0.5" on:click|stopPropagation>
        <RowActions {row} on:clone on:copy on:clipboard on:export />
      </div>
    {/if}
  </svelte:fragment>
</Table>
