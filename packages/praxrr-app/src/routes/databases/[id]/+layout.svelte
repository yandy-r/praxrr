<script lang="ts">
  import Tabs from '#ui/navigation/tabs/Tabs.svelte';
  import {
    GitBranch,
    History,
    GitPullRequestClosed,
    Wrench,
    Settings,
    FileCog,
    Camera,
    PencilLine,
    PackagePlus,
  } from 'lucide-svelte';
  import { page } from '#stores/page.ts';

  $: database = $page.data.database;
  $: currentPath = $page.url.pathname;

  $: tabs = database
    ? [
        {
          label: 'Changes',
          href: `/databases/${database.id}/changes`,
          icon: GitBranch,
          active: currentPath.endsWith('/changes'),
        },
        {
          label: 'Commits',
          href: `/databases/${database.id}/commits`,
          icon: History,
          active: currentPath.includes('/commits'),
        },
        {
          label: 'Conflicts',
          href: `/databases/${database.id}/conflicts`,
          icon: GitPullRequestClosed,
          active: currentPath.includes('/conflicts'),
        },
        {
          label: 'Local overrides',
          href: `/databases/${database.id}/overrides`,
          icon: PencilLine,
          active: currentPath.includes('/overrides'),
        },
        {
          label: 'Import',
          href: `/databases/${database.id}/import`,
          icon: PackagePlus,
          active: currentPath.endsWith('/import'),
        },
        {
          label: 'Tweaks',
          href: `/databases/${database.id}/tweaks`,
          icon: Wrench,
          active: currentPath.includes('/tweaks'),
        },
        {
          label: 'Snapshots',
          href: `/databases/${database.id}/snapshots`,
          icon: Camera,
          active: currentPath.includes('/snapshots'),
        },
        ...(database.has_personal_access_token || database.personal_access_token
          ? [
              {
                label: 'Config',
                href: `/databases/${database.id}/config`,
                icon: FileCog,
                active: currentPath.includes('/config'),
              },
            ]
          : []),
        {
          label: 'Settings',
          href: `/databases/${database.id}/settings`,
          icon: Settings,
          active: currentPath.includes('/settings'),
        },
      ]
    : [];

  $: breadcrumb = {
    parent: {
      label: 'Databases',
      href: '/databases',
    },
    current: database?.name ?? '',
  };
</script>

<div class="p-4 md:p-8">
  <Tabs {tabs} {breadcrumb} responsive />
  <slot />
</div>
