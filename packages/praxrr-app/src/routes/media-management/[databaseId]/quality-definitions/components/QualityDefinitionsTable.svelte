<script lang="ts">
  import RangeScale from '#ui/form/RangeScale.svelte';
  import type { Marker } from '#ui/form/RangeScale.svelte';
  import NumberInput from '#ui/form/NumberInput.svelte';
  import ExpandableTable from '#ui/table/ExpandableTable.svelte';
  import type { Column } from '#ui/table/types.ts';
  import type { QualityDefinitionEntry } from '#shared/pcd/display.ts';
  import { isQualityMapped, type QualityGroup, type UnitOption } from './qualityDefinitionsFormHelpers.ts';

  export let groupedEntries: QualityGroup[];
  export let markersMap: Record<string, Marker[]>;
  export let availableQualityNames: Set<string>;
  export let baseScaleMax: number;
  export let selectedUnit: UnitOption;
  export let createMarkers: (entry: QualityDefinitionEntry) => Marker[];
  export let toDisplayUnit: (value: number) => number;
  export let syncToEntry: (qualityName: string) => void;

  export let expandedRows: Set<string | number>;

  // Table columns
  const columns: Column<QualityGroup>[] = [
    {
      key: 'label',
      header: 'Resolution',
      sortable: false,
    },
    {
      key: 'count',
      header: 'Qualities',
      align: 'right',
      sortable: false,
    },
  ];
</script>

<ExpandableTable
  {columns}
  data={groupedEntries}
  getRowId={(group) => group.resolution}
  emptyMessage="No quality definitions"
  flushExpanded
  bind:expandedRows
>
  <svelte:fragment slot="cell" let:row let:column>
    {#if column.key === 'label'}
      {row.label}
    {:else if column.key === 'count'}
      <span
        class="rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
      >
        {row.entries.length}
      </span>
    {/if}
  </svelte:fragment>

  <svelte:fragment slot="expanded" let:row>
    <div class="divide-y divide-neutral-200 dark:divide-neutral-700">
      {#each row.entries as entry (entry.quality_name)}
        {@const markers = markersMap[entry.quality_name] || createMarkers(entry)}
        {@const isMapped = isQualityMapped(entry.quality_name, availableQualityNames)}
        <div
          class="flex flex-col gap-3 bg-white px-4 py-4 md:flex-row md:items-center md:gap-3 md:pt-5 md:pr-4 md:pb-8 md:pl-8 dark:bg-neutral-900"
        >
          <!-- Quality Name -->
          <div class="text-sm font-medium text-neutral-900 md:w-32 md:shrink-0 dark:text-neutral-100">
            {entry.quality_name}
            {#if !isMapped}
              <p class="mt-1 text-xs text-amber-600 dark:text-amber-400">
                Unmapped quality; save is blocked until this mapping exists.
              </p>
            {/if}
          </div>

          <!-- Range Scale (hidden on mobile) -->
          <div
            class="hidden min-w-0 flex-1 pt-4 pr-16 pl-2 md:block"
            class:pointer-events-none={!isMapped}
            class:opacity-60={!isMapped}
          >
            <RangeScale
              orientation="horizontal"
              direction="start"
              min={0}
              max={baseScaleMax}
              step={1}
              minSeparation={5}
              unit={selectedUnit.short}
              unlimitedValue={baseScaleMax}
              displayTransform={toDisplayUnit}
              bind:markers={markersMap[entry.quality_name]}
              on:change={() => syncToEntry(entry.quality_name)}
            />
          </div>

          <!-- Number Inputs -->
          <div class="flex gap-2 md:contents">
            <div class="flex-1 md:w-24 md:flex-none md:shrink-0">
              <div class="mb-1 flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400">
                Min <span class="text-neutral-400 dark:text-neutral-500">({selectedUnit.short})</span>
              </div>
              <NumberInput
                id="min-{entry.quality_name}"
                name="min-{entry.quality_name}"
                bind:value={markers[0].value}
                min={0}
                max={markers[1].value}
                step={1}
                responsive
                onchange={() => syncToEntry(entry.quality_name)}
                disabled={!isMapped}
              />
            </div>

            <div class="flex-1 md:w-24 md:flex-none md:shrink-0">
              <div class="mb-1 flex items-center gap-1 text-xs font-medium text-green-600 dark:text-green-400">
                Pref <span class="text-neutral-400 dark:text-neutral-500">({selectedUnit.short})</span>
              </div>
              <NumberInput
                id="preferred-{entry.quality_name}"
                name="preferred-{entry.quality_name}"
                bind:value={markers[1].value}
                min={markers[0].value}
                max={markers[2].value}
                step={1}
                responsive
                onchange={() => syncToEntry(entry.quality_name)}
                disabled={!isMapped}
              />
            </div>

            <div class="flex-1 md:w-24 md:flex-none md:shrink-0">
              <div class="mb-1 flex items-center gap-1 text-xs font-medium text-orange-600 dark:text-orange-400">
                Max <span class="text-neutral-400 dark:text-neutral-500">({selectedUnit.short})</span>
              </div>
              <NumberInput
                id="max-{entry.quality_name}"
                name="max-{entry.quality_name}"
                bind:value={markers[2].value}
                min={markers[1].value}
                step={1}
                responsive
                onchange={() => syncToEntry(entry.quality_name)}
                disabled={!isMapped}
              />
            </div>
          </div>
        </div>
      {/each}
    </div>
  </svelte:fragment>
</ExpandableTable>
