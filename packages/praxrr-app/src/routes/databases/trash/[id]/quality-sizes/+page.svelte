<script lang="ts">
  import type { Column } from '#ui/table/types.ts';
  import type { SourcedQualityDefinitionListItem } from '#shared/pcd/display.ts';
  import TrashEntityList from '../components/TrashEntityList.svelte';
  import { TRASH_QUALITY_SIZES_SECTION } from '../components/trashEntityList.ts';
  import type { PageData } from './$types';

  export let data: PageData;

  const extraColumns: Column<SourcedQualityDefinitionListItem>[] = [
    {
      key: 'quality_count',
      header: 'Quality Count',
      align: 'center',
      sortable: true,
    },
  ];
</script>

<TrashEntityList
  section={TRASH_QUALITY_SIZES_SECTION}
  source={data.source}
  sourceContext={data.sourceContext}
  items={data.qualitySizes ?? []}
  skippedEntityCount={data.skippedEntityCount ?? 0}
  {extraColumns}
/>
