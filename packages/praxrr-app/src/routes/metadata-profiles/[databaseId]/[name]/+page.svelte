<script lang="ts">
  import EntityBundleActions from '#ui/bundles/EntityBundleActions.svelte';
  import MetadataProfileForm from '../components/MetadataProfileForm.svelte';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import { goto } from '$app/navigation';
  import type { PageData } from './$types';

  export let data: PageData;

  $: localOverride = data.localOverride && {
    ...data.localOverride,
    afterRevertHref:
      data.localOverride.upstreamName === null
        ? `/metadata-profiles/${data.currentDatabase.id}`
        : `/metadata-profiles/${data.currentDatabase.id}/${encodeURIComponent(data.localOverride.upstreamName)}`,
  };

  // The form reads its data on mount only, so a revert remounts it.
  let revision = 0;
  const handleReverted = () => (revision += 1);

  function handleCancel() {
    goto(`/metadata-profiles/${data.currentDatabase.id}`);
  }
</script>

<svelte:head>
  <title>{data.currentProfile.name} - Metadata Profile - Praxrr</title>
</svelte:head>

<div class="p-4 md:p-8">
  <div class="mb-4">
    <EntityBundleActions
      databaseId={data.currentDatabase.id}
      entityType={'lidarr_metadata_profile'}
      name={data.currentProfile.name}
      {localOverride}
      on:reverted={handleReverted}
    />
  </div>
  {#key revision}
    <MetadataProfileForm
      mode="edit"
      databaseName={data.currentDatabase.name}
      canWriteToBase={data.canWriteToBase}
      actionUrl="?/update"
      initialData={{
        name: data.currentProfile.name,
        description: data.currentProfile.description ?? '',
        primaryTypes: data.currentProfile.primaryTypes,
        secondaryTypes: data.currentProfile.secondaryTypes,
        releaseStatuses: data.currentProfile.releaseStatuses,
      }}
      onCancel={handleCancel}
    />
  {/key}
</div>

<DirtyModal />
