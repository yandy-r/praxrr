<script lang="ts">
  import EntityBundleActions from '#ui/bundles/EntityBundleActions.svelte';
  import { goto } from '$app/navigation';
  import DelayProfileForm from '../components/DelayProfileForm.svelte';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import type { PageData } from './$types';

  export let data: PageData;

  $: localOverride = data.localOverride && {
    ...data.localOverride,
    afterRevertHref:
      data.localOverride.upstreamName === null
        ? `/delay-profiles/${data.currentDatabase.id}`
        : `/delay-profiles/${data.currentDatabase.id}/${encodeURIComponent(data.localOverride.upstreamName)}`,
  };

  // The form reads its data on mount only, so a revert remounts it.
  let revision = 0;
  const handleReverted = () => (revision += 1);

  $: initialData = {
    name: data.delayProfile.name,
    preferredProtocol: data.delayProfile.preferred_protocol,
    usenetDelay: data.delayProfile.usenet_delay ?? 0,
    torrentDelay: data.delayProfile.torrent_delay ?? 0,
    bypassIfHighestQuality: data.delayProfile.bypass_if_highest_quality,
    bypassIfAboveCfScore: data.delayProfile.bypass_if_above_custom_format_score,
    minimumCfScore: data.delayProfile.minimum_custom_format_score ?? 0,
  };

  function handleCancel() {
    goto(`/delay-profiles/${data.currentDatabase.id}`);
  }
</script>

<svelte:head>
  <title>{data.delayProfile.name} - Delay Profiles - {data.currentDatabase.name} - Praxrr</title>
</svelte:head>

<div class="p-4 md:p-8">
  <div class="mb-4">
    <EntityBundleActions
      databaseId={data.currentDatabase.id}
      entityType={'delay_profile'}
      name={data.delayProfile.name}
      {localOverride}
      on:reverted={handleReverted}
    />
  </div>
  {#key revision}
    <DelayProfileForm
      mode="edit"
      databaseName={data.currentDatabase.name}
      canWriteToBase={data.canWriteToBase}
      actionUrl="?/update"
      {initialData}
      onCancel={handleCancel}
    />
  {/key}
</div>

<DirtyModal />
