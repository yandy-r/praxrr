<script lang="ts">
  import { ClipboardCopy, DatabaseZap } from 'lucide-svelte';
  import { createEventDispatcher } from 'svelte';
  import Table from '#ui/table/Table.svelte';
  import Button from '#ui/button/Button.svelte';
  import type { Column } from '#ui/table/types.ts';
  import type { RegularExpressionWithTags } from '#shared/pcd/display.ts';
  import { Tag, Code, FileText, Link, Copy, Download } from 'lucide-svelte';
  import { parseMarkdownInline } from '#shared/markdown/markdown.ts';
  import { locallyModifiedBadgeHtml } from '#ui/badge/locallyModified.ts';
  import { page } from '#stores/page.ts';

  export let expressions: RegularExpressionWithTags[];

  const dispatch = createEventDispatcher<{
    clone: { name: string };
    export: { name: string };
    copy: { name: string };
    clipboard: { name: string };
  }>();

  $: databaseId = $page.params.databaseId;

  function getRowHref(row: RegularExpressionWithTags): string {
    return `/regular-expressions/${databaseId}/${row.id}`;
  }

  function escapeHtml(text: string): string {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  const columns: Column<RegularExpressionWithTags>[] = [
    {
      key: 'name',
      header: 'Name',
      headerIcon: Tag,
      align: 'left',
      sortable: true,
      width: 'w-48',
      cell: (row: RegularExpressionWithTags) => ({
        html: `
					<div>
						<div class="font-medium">${escapeHtml(row.name)}</div>
						${row.locallyModified ? locallyModifiedBadgeHtml() : ''}
						${
              row.tags.length > 0
                ? `
							<div class="mt-1 flex flex-wrap gap-1">
								${row.tags
                  .map(
                    (tag) => `
									<span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-accent-100 text-accent-800 dark:bg-accent-900 dark:text-accent-200">
										${escapeHtml(tag.name)}
									</span>
								`
                  )
                  .join('')}
							</div>
						`
                : ''
            }
					</div>
				`,
      }),
    },
    {
      key: 'pattern',
      header: 'Pattern',
      headerIcon: Code,
      align: 'left',
      width: 'w-[40%]',
      cell: (row: RegularExpressionWithTags) => ({
        html: `<code class="font-mono text-xs bg-neutral-100 dark:bg-neutral-800 px-2 py-1 rounded break-all">${escapeHtml(row.pattern)}</code>`,
      }),
    },
    {
      key: 'description',
      header: 'Description',
      headerIcon: FileText,
      align: 'left',
      width: 'w-[30%]',
      cell: (row: RegularExpressionWithTags) => ({
        html: row.description
          ? `<span class="text-sm text-neutral-600 dark:text-neutral-400 prose-inline">${parseMarkdownInline(row.description)}</span>`
          : `<span class="text-neutral-400">-</span>`,
      }),
    },
    {
      key: 'regex101_id',
      header: 'Regex101',
      headerIcon: Link,
      align: 'left',
      width: 'w-24',
      cell: (row: RegularExpressionWithTags) => ({
        html: row.regex101_id
          ? `<a href="https://regex101.com/r/${escapeHtml(row.regex101_id)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 font-mono text-xs text-accent-600 hover:text-accent-700 dark:text-accent-400 dark:hover:text-accent-300 hover:underline">${escapeHtml(row.regex101_id)}<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg></a>`
          : `<span class="text-neutral-400">-</span>`,
      }),
    },
  ];
</script>

<Table
  data={expressions}
  {columns}
  emptyMessage="No regular expressions found"
  hoverable={true}
  compact={false}
  rowHref={getRowHref}
  rowLabel={(row) => row.name}
  pageSize={50}
>
  <svelte:fragment slot="actions" let:row>
    <!-- presentation role: stopPropagation wrapper; inner buttons carry the interaction -->
    <div role="presentation" class="flex items-center justify-end gap-0.5" on:click|stopPropagation>
      <Button
        icon={Download}
        size="xs"
        variant="ghost"
        tooltip="Download bundle"
        on:click={() => dispatch('export', { name: row.name })}
      />
      <Button
        icon={DatabaseZap}
        size="xs"
        variant="ghost"
        tooltip="Copy to database…"
        on:click={() => dispatch('copy', { name: row.name })}
      />
      <Button
        icon={ClipboardCopy}
        size="xs"
        variant="ghost"
        tooltip="Copy JSON to clipboard"
        on:click={() => dispatch('clipboard', { name: row.name })}
      />
      <Button
        icon={Copy}
        size="xs"
        variant="ghost"
        tooltip="Clone"
        on:click={() => dispatch('clone', { name: row.name })}
      />
    </div>
  </svelte:fragment>
</Table>

<style>
  /* Inline prose styles for markdown content */
  :global(.prose-inline code) {
    background-color: rgb(229 231 235);
    padding: 0.125rem 0.25rem;
    border-radius: 0.25rem;
    font-size: 0.75rem;
    font-family: ui-monospace, monospace;
  }

  :global(.dark .prose-inline code) {
    background-color: rgb(38 38 38);
  }

  :global(.prose-inline strong) {
    font-weight: 600;
  }

  :global(.prose-inline a) {
    color: rgb(var(--color-accent-600));
    text-decoration: underline;
  }

  :global(.dark .prose-inline a) {
    color: rgb(var(--color-accent-400));
  }
</style>
