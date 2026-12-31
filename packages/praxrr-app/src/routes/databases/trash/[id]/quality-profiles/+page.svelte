<script lang="ts">
  import type { Column } from '#ui/table/types.ts';
  import type { QualityProfileTableRow } from '#shared/pcd/display.ts';
  import TrashEntityList from '../components/TrashEntityList.svelte';
  import { TRASH_QUALITY_PROFILES_SECTION } from '../components/trashEntityList.ts';
  import type { PageData } from './$types';

  export let data: PageData;

  const extraColumns: Column<QualityProfileTableRow>[] = [
    {
      key: 'upgrades_allowed',
      header: 'Upgrades',
      align: 'center',
      cell: (row) => (row.upgrades_allowed ? 'Yes' : 'No'),
    },
    {
      key: 'custom_formats',
      header: 'CF Scores',
      align: 'center',
      cell: (row) => String(row.custom_formats?.total ?? 0),
    },
    {
      key: 'language',
      header: 'Language',
      cell: (row) => row.language?.name ?? 'Any',
    },
  ];
</script>

<TrashEntityList
  section={TRASH_QUALITY_PROFILES_SECTION}
  source={data.source}
  sourceContext={data.sourceContext}
  items={data.qualityProfiles ?? []}
  skippedEntityCount={data.skippedEntityCount ?? 0}
  {extraColumns}
/>
