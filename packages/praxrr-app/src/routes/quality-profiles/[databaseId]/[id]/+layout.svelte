<script lang="ts">
  import EntityBundleActions from '#ui/bundles/EntityBundleActions.svelte';
  import Tabs from '#ui/navigation/tabs/Tabs.svelte';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import { page } from '#stores/page.ts';
  import { FileText, Scale, Layers } from 'lucide-svelte';

  $: databaseId = $page.params.databaseId;
  $: profileId = $page.params.id;
  $: currentPath = $page.url.pathname;

  $: tabs = [
    {
      label: 'General',
      href: `/quality-profiles/${databaseId}/${profileId}/general`,
      active: currentPath.includes('/general'),
      icon: FileText,
    },
    {
      label: 'Scoring',
      href: `/quality-profiles/${databaseId}/${profileId}/scoring`,
      active: currentPath.includes('/scoring'),
      icon: Scale,
    },
    {
      label: 'Qualities',
      href: `/quality-profiles/${databaseId}/${profileId}/qualities`,
      active: currentPath.includes('/qualities'),
      icon: Layers,
    },
  ];

  $: entityName =
    ($page.data.profile as { name?: string } | undefined)?.name ?? ($page.data.profileName as string | undefined) ?? '';

  $: backButton = { label: 'Back' };
</script>

<div class="p-4 md:p-8">
  <Tabs {tabs} {backButton} responsive />
  {#if entityName}
    <div class="mb-4">
      <EntityBundleActions databaseId={Number(databaseId)} entityType="quality_profile" name={entityName} />
    </div>
  {/if}
  <slot />
</div>

<DirtyModal />
