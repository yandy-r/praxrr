<script lang="ts">
  import { ToggleRight } from 'lucide-svelte';
  import type { SourcedNamingListItem } from '#shared/pcd/display.ts';
  import ListPage from '../list/ListPage.svelte';
  import type { ListTag, TagColumn } from '../list/rows.ts';
  import { NAMING_SECTION } from '../list/sections.ts';
  import type { PageData } from './$types';

  export let data: PageData;

  const columns: TagColumn<SourcedNamingListItem>[] = [
    {
      key: 'rename',
      header: 'Rename',
      headerIcon: ToggleRight,
      tags: (row) => [row.rename ? { text: 'Enabled', tone: 'success' } : { text: 'Disabled', tone: 'neutral' }],
    },
  ];

  function cardTags(row: SourcedNamingListItem): ListTag[] {
    return [row.rename ? { text: 'Rename Enabled', tone: 'success' } : { text: 'Rename Disabled', tone: 'neutral' }];
  }
</script>

<ListPage
  section={NAMING_SECTION}
  configs={data.namingConfigs}
  currentDatabase={data.currentDatabase}
  canWriteToBase={data.canWriteToBase}
  sourceContext={data.sourceContext}
  {columns}
  {cardTags}
/>
