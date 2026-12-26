<script lang="ts">
  import { isArrAppType } from '#shared/arr/capabilities.ts';
  import type { SourcedQualityDefinitionListItem } from '#shared/pcd/display.ts';
  import ListPage from '../list/ListPage.svelte';
  import { isEditableRow, type ListTag } from '../list/rows.ts';
  import { QUALITY_DEFINITIONS_SECTION } from '../list/sections.ts';
  import type { PageData } from './$types';

  export let data: PageData;

  $: hasMissingQualityMappings = data.qualityDefinitionsConfigs.some(
    (row) => isEditableRow(row, data.currentDatabase.id) && row.quality_count === 0
  );

  function getMappedQualityText(count: number): string {
    if (count === 0) return 'No mapped qualities';
    return count === 1 ? '1 mapped quality' : `${count} mapped qualities`;
  }

  function mappingTags(row: SourcedQualityDefinitionListItem): ListTag[] {
    const hasMappedQualities = row.quality_count > 0;
    const tags: ListTag[] = [];

    if (!isArrAppType(row.arr_type)) {
      tags.push({ text: 'Missing app mapping', tone: 'warning' });
    } else if (!hasMappedQualities) {
      tags.push({ text: 'Missing quality mappings', tone: 'warning' });
    }

    tags.push({ text: getMappedQualityText(row.quality_count), tone: hasMappedQualities ? 'neutral' : 'warning' });
    return tags;
  }
</script>

<ListPage
  section={QUALITY_DEFINITIONS_SECTION}
  configs={data.qualityDefinitionsConfigs}
  currentDatabase={data.currentDatabase}
  canWriteToBase={data.canWriteToBase}
  sourceContext={data.sourceContext}
  cardTags={mappingTags}
  typeTags={mappingTags}
  showAppBadge
>
  {#if hasMissingQualityMappings}
    <div
      class="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
    >
      Some quality definitions are missing API mappings and are shown as "No mapped qualities".
    </div>
  {/if}
</ListPage>
