<script lang="ts">
  import ImpactSimulator from './ImpactSimulator.svelte';
  import type { PageData } from './$types';

  export let data: PageData;
</script>

{#key data.currentDatabase.id}
  <ImpactSimulator {data} />
{/key}
