<script lang="ts">
  import EntityBundleActions from '$ui/bundles/EntityBundleActions.svelte';
  import QualityDefinitionsForm from '../../components/QualityDefinitionsForm.svelte';
  import DirtyModal from '$ui/modal/DirtyModal.svelte';
  import PageTitle from '$ui/meta/PageTitle.svelte';
  import type { PageData } from './$types';

  export let data: PageData;
</script>

<PageTitle parts={[data.qualityDefinitionsConfig.name, 'Lidarr Quality Definitions', data.currentDatabase.name]} />

<EntityBundleActions
  databaseId={data.currentDatabase.id}
  entityType="lidarr_quality_definitions"
  name={data.qualityDefinitionsConfig.name}
/>

<QualityDefinitionsForm
  mode="edit"
  arrType="lidarr"
  databaseName={data.currentDatabase.name}
  canWriteToBase={data.canWriteToBase}
  actionUrl="?/update"
  availableQualities={data.availableQualities}
  initialData={data.qualityDefinitionsConfig}
/>

<DirtyModal />
