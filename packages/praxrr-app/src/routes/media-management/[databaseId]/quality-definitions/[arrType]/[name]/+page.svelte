<script lang="ts">
  import EntityBundleActions from '#ui/bundles/EntityBundleActions.svelte';
  import QualityDefinitionsForm from '../../components/QualityDefinitionsForm.svelte';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import PageTitle from '#ui/meta/PageTitle.svelte';
  import { ARR_APPS } from '#shared/arr/capabilities.ts';
  import type { PageData } from './$types';

  export let data: PageData;

  $: localOverride = data.localOverride && {
    ...data.localOverride,
    afterRevertHref:
      data.localOverride.upstreamName === null
        ? `/media-management/${data.currentDatabase.id}/quality-definitions`
        : `/media-management/${data.currentDatabase.id}/quality-definitions/${data.arrType}/${encodeURIComponent(data.localOverride.upstreamName)}`,
  };

  // The form reads its data on mount only, so a revert remounts it.
  let revision = 0;
  const handleReverted = () => (revision += 1);
</script>

<PageTitle
  parts={[
    data.qualityDefinitionsConfig.name,
    `${ARR_APPS[data.arrType].label} Quality Definitions`,
    data.currentDatabase.name,
  ]}
/>

<EntityBundleActions
  databaseId={data.currentDatabase.id}
  entityType={`${data.arrType}_quality_definitions`}
  name={data.qualityDefinitionsConfig.name}
  {localOverride}
  on:reverted={handleReverted}
/>

<!-- One page serves every Arr and config; remount the form when the target changes so it never keeps the previous config's state. -->
{#key revision}
  {#key `${data.arrType}:${data.qualityDefinitionsConfig.name}`}
    <QualityDefinitionsForm
      mode="edit"
      arrType={data.arrType}
      databaseName={data.currentDatabase.name}
      canWriteToBase={data.canWriteToBase}
      actionUrl="?/update"
      availableQualities={data.availableQualities}
      initialData={data.qualityDefinitionsConfig}
    />
  {/key}
{/key}

<DirtyModal />
