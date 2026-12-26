<script lang="ts">
  // Selectable outgoing (draft) changes table for the database changes page.
  import ExpandableTable from '#ui/table/ExpandableTable.svelte';
  import QualityProfileDiff from './QualityProfileDiff.svelte';
  import SectionRenderer from './SectionRenderer.svelte';
  import { Check } from 'lucide-svelte';
  import IconCheckbox from '#ui/form/IconCheckbox.svelte';
  import type { Column } from '#ui/table/types.ts';
  import type { DraftEntityChange } from './types';
  import { parseUTC } from '#shared/utils/dates.ts';
  import { formatOperation, getOperationClass, formatEntity } from './changesHelpers';
  import { formatRelativeDate } from '#lib/client/utils/format.ts';

  export let draftChanges: DraftEntityChange[];
  export let selected: Set<string>;
  export let autoSelectedKeys: Set<string>;
  export let onToggleRow: (key: string) => void;

  const outgoingColumns: Column<DraftEntityChange>[] = [
    { key: 'select', header: '', width: 'w-12', align: 'center', hideOnMobile: true },
    { key: 'operation', header: 'Operation', width: 'w-28' },
    { key: 'entity', header: 'Entity', width: 'w-36' },
    { key: 'name', header: 'Name' },
    { key: 'summary', header: 'Summary' },
    { key: 'updatedAt', header: 'Updated', width: 'w-28', align: 'right' },
  ];
</script>

<ExpandableTable
  columns={outgoingColumns}
  data={draftChanges}
  getRowId={(row) => row.key}
  emptyMessage="No unpublished changes"
  responsive
  chevronPosition="right"
  expandOnRowClick={false}
  flushExpanded={true}
  onRowClick={(row) => onToggleRow(row.key)}
  primaryColumnKey="name"
  disableExpandWhen={(row) => row.operation === 'delete'}
>
  <svelte:fragment slot="cell" let:row let:column>
    {#if column.key === 'select'}
      {#if row.generated}
        <span class="inline-block h-5 w-5"></span>
      {:else}
        <IconCheckbox
          label={`Select ${row.name} change`}
          checked={selected.has(row.key)}
          icon={Check}
          color={autoSelectedKeys.has(row.key) ? '#f59e0b' : 'blue'}
          variant={autoSelectedKeys.has(row.key) ? 'filled' : 'filled'}
          shape="circle"
          stopPropagation
          on:click={() => onToggleRow(row.key)}
          title={autoSelectedKeys.has(row.key) ? 'Auto-selected (required by other changes)' : 'Selected'}
        />
      {/if}
    {:else if column.key === 'operation'}
      <span class="inline-flex rounded px-2 py-0.5 font-mono text-xs {getOperationClass(row.operation)}">
        {formatOperation(row.operation)}
      </span>
    {:else if column.key === 'entity'}
      <span class="text-sm text-neutral-700 dark:text-neutral-300">
        {formatEntity(row.entity)}
      </span>
    {:else if column.key === 'summary'}
      <span class="text-sm text-neutral-600 dark:text-neutral-400">
        {row.summary}
      </span>
    {:else if column.key === 'name'}
      <div class="flex flex-col gap-1">
        <span class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
          {row.name}
        </span>
        {#if row.requires && row.requires.length > 0}
          <span class="text-xs text-neutral-500 dark:text-neutral-400">
            Requires:{' '}
            {row.requires.map((requirement) => `${formatEntity(requirement.entity)} "${requirement.name}"`).join(', ')}
          </span>
        {/if}
      </div>
    {:else if column.key === 'updatedAt'}
      <span class="font-mono text-xs text-neutral-500 dark:text-neutral-400">
        {formatRelativeDate(parseUTC(row.updatedAt), '-')}
      </span>
    {/if}
  </svelte:fragment>

  <svelte:fragment slot="expanded" let:row>
    <div class="px-4 py-3 md:px-6 md:py-4">
      {#if row.entity === 'quality_profile'}
        <QualityProfileDiff sections={row.sections} operation={row.operation} />
      {:else}
        <SectionRenderer sections={row.sections} operation={row.operation} />
      {/if}
    </div>
  </svelte:fragment>
</ExpandableTable>
