<script lang="ts">
  // Incoming commits table for the database changes page.
  import ExpandableTable from '#ui/table/ExpandableTable.svelte';
  import { ExternalLink, FileText } from 'lucide-svelte';
  import type { Commit } from '#utils/git/types.ts';
  import type { Column } from '#ui/table/types.ts';
  import { parseUTC } from '#shared/utils/dates.ts';
  import { getDateSortValue } from './changesHelpers';
  import { formatRelativeDate } from '#lib/client/utils/format.ts';

  export let commits: Commit[];
  export let repositoryUrl: string;

  function getCommitUrl(hash: string): string {
    return `${repositoryUrl}/commit/${hash}`;
  }

  const incomingColumns: Column<Commit>[] = [
    { key: 'shortHash', header: 'Commit', width: 'w-24' },
    { key: 'message', header: 'Message' },
    { key: 'author', header: 'Author', width: 'w-40' },
    {
      key: 'date',
      header: 'Date',
      width: 'w-28',
      align: 'right',
      sortable: true,
      sortAccessor: (row) => getDateSortValue(row.date),
    },
  ];
</script>

<ExpandableTable
  columns={incomingColumns}
  data={commits}
  getRowId={(row) => row.hash}
  emptyMessage="No incoming changes"
  responsive
>
  <svelte:fragment slot="cell" let:row let:column>
    {#if column.key === 'shortHash'}
      <a
        href={getCommitUrl(row.hash)}
        target="_blank"
        rel="noopener noreferrer"
        on:click|stopPropagation
        class="text-accent-600 dark:text-accent-400 inline-flex items-center gap-1.5 font-mono text-xs hover:underline"
      >
        {row.shortHash}
        <ExternalLink size={12} />
      </a>
    {:else if column.key === 'message'}
      <span class="line-clamp-1 text-sm text-neutral-900 dark:text-neutral-100">
        {row.message}
      </span>
    {:else if column.key === 'author'}
      <span class="text-sm text-neutral-600 dark:text-neutral-400">
        {row.author}
      </span>
    {:else if column.key === 'date'}
      <span class="font-mono text-xs text-neutral-500 dark:text-neutral-400">
        {formatRelativeDate(parseUTC(row.date), '-')}
      </span>
    {/if}
  </svelte:fragment>

  <svelte:fragment slot="expanded" let:row>
    <div class="space-y-2">
      <div class="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
        <FileText size={14} />
        <span>{row.files.length} file{row.files.length !== 1 ? 's' : ''} changed</span>
      </div>
      {#if row.files.length > 0}
        <div class="grid gap-1">
          {#each row.files as file}
            <code
              class="block rounded bg-neutral-100 px-2 py-1 font-mono text-xs text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
            >
              {file}
            </code>
          {/each}
        </div>
      {/if}
    </div>
  </svelte:fragment>
</ExpandableTable>
