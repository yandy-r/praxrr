<script lang="ts">
  import GoalsEditor from './GoalsEditor.svelte';
  import type { PageData } from './$types';

  export let data: PageData;
</script>

{#key data.currentDatabase.id}
  <GoalsEditor {data} />
{/key}
