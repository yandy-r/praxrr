<script lang="ts">
  import EntityBundleActions from '#ui/bundles/EntityBundleActions.svelte';
  import MediaSettingsForm from '../../components/MediaSettingsForm.svelte';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import PageTitle from '#ui/meta/PageTitle.svelte';
  import { ARR_APPS } from '#shared/arr/capabilities.ts';
  import type { PageData } from './$types';

  export let data: PageData;
</script>

<PageTitle
  parts={[data.mediaSettingsConfig.name, `${ARR_APPS[data.arrType].label} Media Settings`, data.currentDatabase.name]}
/>

<EntityBundleActions
  databaseId={data.currentDatabase.id}
  entityType={`${data.arrType}_media_settings`}
  name={data.mediaSettingsConfig.name}
/>

<MediaSettingsForm
  mode="edit"
  arrType={data.arrType}
  databaseName={data.currentDatabase.name}
  canWriteToBase={data.canWriteToBase}
  actionUrl="?/update"
  initialData={data.mediaSettingsConfig}
/>

<DirtyModal />
