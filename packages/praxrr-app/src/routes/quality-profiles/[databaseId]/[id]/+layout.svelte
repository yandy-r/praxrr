<script lang="ts">
  import EntityBundleActions from '#ui/bundles/EntityBundleActions.svelte';
  import Tabs from '#ui/navigation/tabs/Tabs.svelte';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import { page } from '#stores/page.ts';
  import type { LayoutData } from './$types';
  import { FileText, Scale, Layers } from 'lucide-svelte';

  export let data: LayoutData;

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

  $: localOverride = data.localOverride && {
    ...data.localOverride,
    // Ids of upstream entities survive a revert; anything else goes back to the list.
    afterRevertHref: data.localOverride.upstreamName === null ? `/quality-profiles/${databaseId}` : currentPath,
  };

  // Forms read their data on mount only, so a revert remounts the tab.
  let revision = 0;
  const handleReverted = () => (revision += 1);

  $: backButton = { label: 'Back' };
</script>

<div class="p-4 md:p-8">
  <Tabs {tabs} {backButton} responsive />
  {#if entityName}
    <div class="mb-4">
      <EntityBundleActions
        databaseId={Number(databaseId)}
        entityType="quality_profile"
        name={entityName}
        {localOverride}
        on:reverted={handleReverted}
      />
    </div>
  {/if}
  {#key revision}
    <slot />
  {/key}
</div>

<DirtyModal />
