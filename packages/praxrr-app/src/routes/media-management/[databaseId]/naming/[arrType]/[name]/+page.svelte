<script lang="ts">
  import EntityBundleActions from '#ui/bundles/EntityBundleActions.svelte';
  import RadarrNamingForm from '../../components/RadarrNamingForm.svelte';
  import SonarrNamingForm from '../../components/SonarrNamingForm.svelte';
  import LidarrNamingForm from '../../components/LidarrNamingForm.svelte';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import PageTitle from '#ui/meta/PageTitle.svelte';
  import { ARR_APPS } from '#shared/arr/capabilities.ts';
  import type { PageData } from './$types';

  export let data: PageData;

  $: naming = data.naming;
</script>

<PageTitle parts={[naming.config.name, `${ARR_APPS[naming.arrType].label} Naming`, data.currentDatabase.name]} />

<EntityBundleActions
  databaseId={data.currentDatabase.id}
  entityType={`${naming.arrType}_naming`}
  name={naming.config.name}
/>

{#if naming.arrType === 'radarr'}
  <RadarrNamingForm
    mode="edit"
    databaseName={data.currentDatabase.name}
    canWriteToBase={data.canWriteToBase}
    actionUrl="?/update"
    initialData={naming.config}
  />
{:else if naming.arrType === 'sonarr'}
  <SonarrNamingForm
    mode="edit"
    databaseName={data.currentDatabase.name}
    canWriteToBase={data.canWriteToBase}
    actionUrl="?/update"
    initialData={naming.config}
  />
{:else}
  <LidarrNamingForm
    mode="edit"
    databaseName={data.currentDatabase.name}
    canWriteToBase={data.canWriteToBase}
    actionUrl="?/update"
    initialData={naming.config}
  />
{/if}

<DirtyModal />
