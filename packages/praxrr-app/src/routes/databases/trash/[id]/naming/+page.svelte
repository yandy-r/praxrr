<script lang="ts">
  import TrashEntityList from '../components/TrashEntityList.svelte';
  import { TRASH_NAMING_SECTION } from '../components/trashEntityList.ts';
  import type { PageData } from './$types';

  export let data: PageData;
</script>

<TrashEntityList
  section={TRASH_NAMING_SECTION}
  source={data.source}
  sourceContext={data.sourceContext}
  items={data.namingConfigs ?? []}
  skippedEntityCount={data.skippedEntityCount ?? 0}
/>
