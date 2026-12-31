<script lang="ts">
  import { uniqueId } from '#lib/client/utils/uniqueId.ts';
  import EntityFormShell from '#ui/form/EntityFormShell.svelte';
  import type { Marker } from '#ui/form/RangeScale.svelte';
  import { initEdit, initCreate, update } from '#lib/client/stores/dirty.ts';
  import type { ArrType } from '#shared/pcd/types.ts';
  import type { QualityDefinitionsConfig, QualityDefinitionEntry } from '#shared/pcd/display.ts';
  import QualityUnitSelector from './QualityUnitSelector.svelte';
  import QualityDefinitionsTable from './QualityDefinitionsTable.svelte';
  import {
    getResolutionGroup,
    isQualityMapped,
    normalizeQualityName,
    RADARR_UNITS,
    RESOLUTION_GROUP_LABELS,
    RESOLUTION_GROUP_ORDER,
    SONARR_UNITS,
    type QualityGroup,
    type ResolutionGroup,
  } from './qualityDefinitionsFormHelpers.ts';

  export let mode: 'create' | 'edit';
  export let arrType: ArrType;
  export let databaseName: string;
  export let canWriteToBase: boolean = false;
  export let actionUrl: string = '';
  export let availableQualities: string[] = [];
  export let initialData: QualityDefinitionsConfig | null;

  // Form state
  let configName = initialData?.name ?? '';
  let entries: QualityDefinitionEntry[] = initialData?.entries ?? [];

  $: if (mode === 'create' && entries.length === 0 && availableQualities.length > 0) {
    entries = availableQualities.map((quality_name) => ({
      quality_name,
      min_size: 0,
      max_size: baseScaleMax,
      preferred_size: baseScaleMax,
    }));
  }

  // Dirty tracking
  interface DirtyFormData {
    name: string;
    entries: QualityDefinitionEntry[];
    [key: string]: unknown;
  }

  function mapToFormData(data: QualityDefinitionsConfig | null): DirtyFormData {
    return {
      name: data?.name ?? '',
      entries: data?.entries ?? [],
    };
  }

  if (mode === 'create') {
    initCreate(mapToFormData(initialData));
  } else {
    initEdit(mapToFormData(initialData));
  }

  $: update('name', configName);
  $: update('entries', entries);

  let expandedRows: Set<string | number> = new Set();

  $: arrLabel = arrType === 'radarr' ? 'Radarr' : arrType === 'sonarr' ? 'Sonarr' : 'Lidarr';
  $: availableQualityNames = new Set(
    availableQualities.map((quality) => normalizeQualityName(quality)).filter((quality) => quality.length > 0)
  );
  $: unmappedQualityNames = (() => {
    const seen = new Set<string>();
    const unmapped: string[] = [];

    for (const entry of entries) {
      const normalized = normalizeQualityName(entry.quality_name);
      if (normalized.length === 0) {
        continue;
      }

      if (!isQualityMapped(entry.quality_name, availableQualityNames) && !seen.has(normalized)) {
        seen.add(normalized);
        unmapped.push(entry.quality_name);
      }
    }

    return unmapped.sort((a, b) => a.localeCompare(b));
  })();

  $: hasUnmappedQualities = unmappedQualityNames.length > 0;
  $: title = mode === 'create' ? `New ${arrLabel} Quality Definitions` : `Edit ${arrLabel} Quality Definitions`;
  $: description =
    mode === 'create'
      ? `Create a new ${arrLabel} quality definitions configuration for ${databaseName}`
      : `Update ${arrLabel} quality definitions configuration`;
  $: isValid = configName.trim() !== '' && entries.length > 0 && !hasUnmappedQualities;

  // Max scale value based on arr type (in base unit MB/min)
  $: baseScaleMax = arrType === 'radarr' ? 2000 : 1000;

  $: unitOptions = arrType === 'radarr' ? RADARR_UNITS : SONARR_UNITS;
  $: defaultUnit = arrType === 'radarr' ? 'gb-2hr' : 'gb-45';

  let selectedUnitId: string = defaultUnit;
  const unitDropdownId = uniqueId('quality-unit-dropdown');
  $: selectedUnit = unitOptions.find((u) => u.id === selectedUnitId) || unitOptions[0];

  // Convert from base (MB/min) to display unit
  function toDisplayUnit(value: number): number {
    return value * selectedUnit.multiplier;
  }

  $: groupedEntries = (() => {
    const groups: Map<ResolutionGroup, QualityDefinitionEntry[]> = new Map();

    for (const res of RESOLUTION_GROUP_ORDER) {
      groups.set(res, []);
    }

    // Group entries
    for (const entry of entries) {
      const resolution = getResolutionGroup(entry.quality_name);
      groups.get(resolution)?.push(entry);
    }

    // Convert to array, filtering empty groups
    const result: QualityGroup[] = [];
    for (const res of RESOLUTION_GROUP_ORDER) {
      const groupEntries = groups.get(res) || [];
      if (groupEntries.length > 0) {
        result.push({
          resolution: res,
          label: RESOLUTION_GROUP_LABELS[res],
          entries: groupEntries,
        });
      }
    }
    return result;
  })();

  // Markers for each quality
  function createMarkers(entry: QualityDefinitionEntry): Marker[] {
    const scaleMax = baseScaleMax;
    return [
      { id: 'min', label: 'Min', color: 'blue', value: entry.min_size },
      {
        id: 'preferred',
        label: 'Preferred',
        color: 'green',
        value: entry.preferred_size === 0 ? scaleMax : entry.preferred_size,
      },
      { id: 'max', label: 'Max', color: 'orange', value: entry.max_size === 0 ? scaleMax : entry.max_size },
    ];
  }

  let markersMap: Record<string, Marker[]> = {};

  $: {
    entries.forEach((entry) => {
      if (!markersMap[entry.quality_name]) {
        markersMap[entry.quality_name] = createMarkers(entry);
      }
    });
  }

  function syncToEntry(qualityName: string) {
    const markers = markersMap[qualityName];
    const entry = entries.find((e) => e.quality_name === qualityName);
    if (markers && entry) {
      entry.min_size = markers[0].value;
      entry.preferred_size = markers[1].value;
      entry.max_size = markers[2].value;
      entries = entries; // trigger reactivity
    }
  }

  // Note: API uses 0 for "unlimited", so convert baseScaleMax → 0 on save
  $: entriesForSubmit = JSON.stringify(
    entries.map((e) => ({
      quality_name: e.quality_name,
      min_size: e.min_size,
      max_size: e.max_size >= baseScaleMax ? 0 : e.max_size,
      preferred_size: e.preferred_size >= baseScaleMax ? 0 : e.preferred_size,
    }))
  );
</script>

<EntityFormShell
  {mode}
  {title}
  {description}
  headingLevel="h1"
  {canWriteToBase}
  {actionUrl}
  {isValid}
  detachedForm={true}
  formClass="space-y-6 md:px-4"
  submitText={mode === 'create' ? 'Create' : 'Save'}
  savingText="Saving..."
  saveSuccessMessage={mode === 'create' ? 'Quality definitions created!' : 'Quality definitions updated!'}
  deleteSuccessMessage="Quality definitions deleted"
  deleteModalHeader={`Delete ${arrLabel} quality definitions`}
  deleteModalMessage="This will remove the quality definitions config and write a delete op. You can recreate it later if needed."
>
  <svelte:fragment slot="header-actions">
    <QualityUnitSelector {unitOptions} {selectedUnit} {unitDropdownId} bind:selectedUnitId />

    {#if hasUnmappedQualities}
      <p class="mt-1 text-xs text-amber-700 dark:text-amber-300">
        Some quality names are missing API mappings for {arrLabel}: {unmappedQualityNames.join(', ')}. Save is disabled
        until mappings are available.
      </p>
    {/if}
  </svelte:fragment>

  <svelte:fragment slot="hidden-fields">
    <input type="hidden" name="arrType" value={arrType} />
    <input type="hidden" name="name" value={configName} />
    <input type="hidden" name="entries" value={entriesForSubmit} />
  </svelte:fragment>

  <div>
    <label for="name" class="block text-sm font-medium text-neutral-700 dark:text-neutral-300">
      Name <span class="text-red-500">*</span>
    </label>
    <input
      type="text"
      id="name"
      bind:value={configName}
      placeholder="e.g., default"
      class="focus:border-accent-500 focus:ring-accent-500 mt-1 block w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base text-neutral-900 placeholder-neutral-400 focus:ring-1 focus:outline-none sm:text-sm dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100 dark:placeholder-neutral-500"
    />
  </div>

  {#if entries.length === 0}
    <div
      class="rounded-lg border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-900"
    >
      <p class="text-neutral-600 dark:text-neutral-400">
        No qualities available for {arrLabel}
      </p>
    </div>
  {:else}
    <QualityDefinitionsTable
      {groupedEntries}
      bind:markersMap
      bind:expandedRows
      {availableQualityNames}
      {baseScaleMax}
      {selectedUnit}
      {createMarkers}
      {toDisplayUnit}
      {syncToEntry}
    />
  {/if}
</EntityFormShell>
