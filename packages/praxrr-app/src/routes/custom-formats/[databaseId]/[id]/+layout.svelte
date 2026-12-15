<script lang="ts">
  import EntityBundleActions from '#ui/bundles/EntityBundleActions.svelte';
  import Tabs from '#ui/navigation/tabs/Tabs.svelte';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import { page } from '#stores/page.ts';
  import type { LayoutData } from './$types';
  import { FileText, Filter, FlaskConical } from 'lucide-svelte';

  export let data: LayoutData;

  $: databaseId = $page.params.databaseId;
  $: formatId = $page.params.id;
  $: currentPath = $page.url.pathname;

  $: tabs = [
    {
      label: 'General',
      href: `/custom-formats/${databaseId}/${formatId}/general`,
      active: currentPath.includes('/general'),
      icon: FileText,
    },
    {
      label: 'Conditions',
      href: `/custom-formats/${databaseId}/${formatId}/conditions`,
      active: currentPath.includes('/conditions'),
      icon: Filter,
    },
    {
      label: 'Testing',
      href: `/custom-formats/${databaseId}/${formatId}/testing`,
      active: currentPath.includes('/testing'),
      icon: FlaskConical,
    },
  ];

  $: entityName = ($page.data.format as { name?: string } | undefined)?.name ?? '';

  // A locally added test case disappears with the revert, so its page falls back to the test list.
  $: currentTabPath = currentPath.replace(/(\/testing)\/.*$/, '$1');
  $: localOverride = data.localOverride && {
    ...data.localOverride,
    // Ids of upstream entities survive a revert; anything else goes back to the list.
    afterRevertHref: data.localOverride.upstreamName === null ? `/custom-formats/${databaseId}` : currentTabPath,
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
        entityType="custom_format"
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
