<script lang="ts">
  import ScoreSimulator from './ScoreSimulator.svelte';
  import type { PageData } from './$types';

  export let data: PageData;
</script>

{#key data.currentDatabase.id}
  <ScoreSimulator {data} />
{/key}
