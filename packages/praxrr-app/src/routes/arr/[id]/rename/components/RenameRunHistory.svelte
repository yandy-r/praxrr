<script lang="ts">
  import { FileText } from 'lucide-svelte';
  import type { RenameJobLog } from '#lib/server/rename/types.ts';
  import RunHistory from '#ui/run-history/RunHistory.svelte';
  import ExpandableTable from '#ui/table/ExpandableTable.svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import type { Column } from '#ui/table/types.ts';

  export let runs: RenameJobLog[] = [];

  const columns: Column<RenameJobLog>[] = [
    { key: 'runNumber', header: '#', sortable: false },
    { key: 'date', header: 'Date', sortable: true },
    { key: 'duration', header: 'Duration', sortable: false },
    { key: 'status', header: 'Status', sortable: true },
    { key: 'summary', header: 'Summary', sortable: false },
  ];

  function matchesQuery(run: RenameJobLog, queryLower: string): boolean {
    return run.renamedItems.some((r) => r.title.toLowerCase().includes(queryLower));
  }

  function getFileName(path: string): string {
    return path.split('/').pop() || path;
  }
</script>

<RunHistory
  {runs}
  {columns}
  searchKeyPrefix="renameRunHistorySearch"
  {matchesQuery}
  emptyMessage="No rename runs yet. Configure and enable rename to start."
>
  <svelte:fragment slot="date-badges" let:row>
    {#if row.config.dryRun}
      <span
        class="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/50 dark:text-amber-400"
      >
        DRY
      </span>
    {/if}
    {#if row.config.manual}
      <span
        class="rounded bg-blue-100 px-1.5 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-900/50 dark:text-blue-400"
      >
        MANUAL
      </span>
    {/if}
  </svelte:fragment>

  <svelte:fragment slot="cell" let:row let:column>
    {#if column.key === 'summary'}
      <span class="text-sm text-neutral-600 dark:text-neutral-400">
        <span class="font-mono">{row.library.totalItems.toLocaleString()}</span> scanned
        <span class="mx-1 text-neutral-300 dark:text-neutral-600">&rarr;</span>
        <span class="font-mono">{row.results.filesNeedingRename}</span> need rename
        <span class="mx-1 text-neutral-300 dark:text-neutral-600">&rarr;</span>
        <span class="font-mono">{row.results.filesRenamed}</span>
        {row.config.dryRun ? 'would rename' : 'renamed'}
      </span>
    {/if}
  </svelte:fragment>

  <svelte:fragment slot="expanded" let:row>
    <div class="space-y-3 p-6">
      <!-- Config -->
      <div class="flex">
        <span class="w-24 shrink-0 text-sm font-medium text-neutral-500 dark:text-neutral-400">Config</span>
        <span class="text-sm text-neutral-900 dark:text-neutral-100">
          {#if row.config.renameFolders}Folders enabled{:else}Files only{/if}
          {#if row.config.ignoreTag}
            | Ignore tag: "{row.config.ignoreTag}"
          {/if}
        </span>
      </div>

      <!-- Library -->
      <div class="flex">
        <span class="w-24 shrink-0 text-sm font-medium text-neutral-500 dark:text-neutral-400">Library</span>
        <span class="text-sm text-neutral-900 dark:text-neutral-100">
          <span class="font-mono">{row.library.totalItems.toLocaleString()}</span> items
          <span class="ml-1 font-mono text-xs text-neutral-500 dark:text-neutral-400">
            ({row.library.fetchDurationMs}ms)
          </span>
        </span>
      </div>

      <!-- Filtering -->
      {#if row.filtering.skippedByTag > 0}
        <div class="flex">
          <span class="w-24 shrink-0 text-sm font-medium text-neutral-500 dark:text-neutral-400">Filtered</span>
          <span class="text-sm text-neutral-900 dark:text-neutral-100">
            <span class="font-mono">{row.filtering.skippedByTag}</span> skipped by tag
            <span class="mx-1 text-neutral-400">&rarr;</span>
            <span class="font-mono font-medium">{row.filtering.afterIgnoreTag}</span> remaining
          </span>
        </div>
      {/if}

      <!-- Results -->
      <div class="flex">
        <span class="w-24 shrink-0 text-sm font-medium text-neutral-500 dark:text-neutral-400">Results</span>
        <span class="text-sm text-neutral-900 dark:text-neutral-100">
          {#if row.config.dryRun}
            <span class="font-mono">{row.results.filesNeedingRename}</span> files would be renamed
          {:else}
            <span class="font-mono">{row.results.filesRenamed}</span>/<span class="font-mono">
              {row.results.filesNeedingRename}
            </span>
            files renamed
            {#if row.results.foldersRenamed > 0}
              , <span class="font-mono">{row.results.foldersRenamed}</span> folders
            {/if}
          {/if}
          {#if row.results.commandsFailed > 0}
            <span class="font-mono text-red-600 dark:text-red-400">, {row.results.commandsFailed} failed</span>
          {/if}
        </span>
      </div>

      <!-- Renamed Items -->
      {#if row.renamedItems.length > 0}
        {@const itemsColumns = [
          { key: 'title', header: 'Title', sortable: false },
          { key: 'files', header: 'Files', sortable: false, align: 'center' as const },
        ]}
        <div class="mt-4 border-t border-neutral-200 pt-4 dark:border-neutral-700">
          <div class="mb-3 flex items-center gap-1.5 text-sm font-medium text-neutral-700 dark:text-neutral-300">
            <FileText size={14} />
            Items {row.config.dryRun ? 'Needing Rename' : 'Renamed'}
          </div>
          <ExpandableTable
            columns={itemsColumns}
            data={row.renamedItems}
            getRowId={(item) => item.id}
            compact={true}
            emptyMessage="No items"
            responsive
          >
            <svelte:fragment slot="cell" let:row={item} let:column>
              {#if column.key === 'title'}
                <span class="text-neutral-900 dark:text-neutral-100">{item.title}</span>
              {:else if column.key === 'files'}
                <Badge variant="neutral" mono>{item.files.length}</Badge>
              {/if}
            </svelte:fragment>

            <svelte:fragment slot="expanded" let:row={item}>
              <div class="space-y-3 p-4">
                {#each item.files as file}
                  <div class="space-y-1">
                    <div class="flex gap-2">
                      <span class="w-12 shrink-0 text-xs font-medium text-neutral-500 dark:text-neutral-400">
                        From:
                      </span>
                      <span class="font-mono text-xs break-all text-neutral-700 dark:text-neutral-300">
                        {getFileName(file.existingPath)}
                      </span>
                    </div>
                    <div class="flex gap-2">
                      <span class="w-12 shrink-0 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                        To:
                      </span>
                      <span class="font-mono text-xs break-all text-neutral-700 dark:text-neutral-300">
                        {getFileName(file.newPath)}
                      </span>
                    </div>
                  </div>
                {/each}
              </div>
            </svelte:fragment>
          </ExpandableTable>
        </div>
      {/if}
    </div>
  </svelte:fragment>
</RunHistory>
