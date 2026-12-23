<script lang="ts">
  import InstanceForm from '../../components/InstanceForm.svelte';
  import type { ActionData } from './$types';

  export let form: ActionData;
</script>

<svelte:head>
  <title>Link Custom Database - Praxrr</title>
</svelte:head>

<div class="p-4 md:p-8">
  <InstanceForm mode="create" {form} />
</div>
