<script lang="ts">
  import { Info, RefreshCw } from 'lucide-svelte';
  import type { MediaSettingsListItem } from '#shared/pcd/display.ts';
  import ListPage from '../list/ListPage.svelte';
  import type { ListTag, TagColumn } from '../list/rows.ts';
  import { MEDIA_SETTINGS_SECTION } from '../list/sections.ts';
  import type { PageData } from './$types';

  export let data: PageData;

  const propersRepacksTags: Record<string, ListTag> = {
    doNotPrefer: { text: 'Do Not Prefer', tone: 'neutral' },
    preferAndUpgrade: { text: 'Prefer & Upgrade', tone: 'success' },
    doNotUpgradeAutomatically: { text: 'No Auto Upgrade', tone: 'warning' },
  };

  function getPropersRepacksTag(row: MediaSettingsListItem): ListTag {
    return propersRepacksTags[row.propers_repacks] ?? { text: row.propers_repacks, tone: 'neutral' };
  }

  const columns: TagColumn<MediaSettingsListItem>[] = [
    {
      key: 'propers_repacks',
      header: 'Propers & Repacks',
      headerIcon: RefreshCw,
      tags: (row) => [getPropersRepacksTag(row)],
    },
    {
      key: 'enable_media_info',
      header: 'Media Info',
      headerIcon: Info,
      tags: (row) => [
        row.enable_media_info ? { text: 'Enabled', tone: 'success' } : { text: 'Disabled', tone: 'neutral' },
      ],
    },
  ];

  function cardTags(row: MediaSettingsListItem): ListTag[] {
    return [
      getPropersRepacksTag(row),
      row.enable_media_info ? { text: 'Media Info', tone: 'success' } : { text: 'No Media Info', tone: 'neutral' },
    ];
  }
</script>

<ListPage
  section={MEDIA_SETTINGS_SECTION}
  configs={data.mediaSettingsConfigs}
  currentDatabase={data.currentDatabase}
  canWriteToBase={data.canWriteToBase}
  {columns}
  {cardTags}
/>
