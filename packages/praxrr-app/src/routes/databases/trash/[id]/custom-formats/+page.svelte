<script lang="ts">
  import type { Column } from '#ui/table/types.ts';
  import type { CustomFormatTableRow } from '#shared/pcd/display.ts';
  import TrashEntityList from '../components/TrashEntityList.svelte';
  import { TRASH_CUSTOM_FORMATS_SECTION } from '../components/trashEntityList.ts';
  import type { PageData } from './$types';

  export let data: PageData;

  const extraColumns: Column<CustomFormatTableRow>[] = [
    {
      key: 'description',
      header: 'Description',
      cell: (row) =>
        row.description ? row.description.substring(0, 80) + (row.description.length > 80 ? '...' : '') : '-',
    },
    {
      key: 'conditions',
      header: 'Conditions',
      align: 'center',
      cell: (row) => String(row.conditions?.length ?? 0),
    },
  ];
</script>

<TrashEntityList
  section={TRASH_CUSTOM_FORMATS_SECTION}
  source={data.source}
  sourceContext={data.sourceContext}
  items={data.customFormats ?? []}
  skippedEntityCount={data.skippedEntityCount ?? 0}
  {extraColumns}
/>
