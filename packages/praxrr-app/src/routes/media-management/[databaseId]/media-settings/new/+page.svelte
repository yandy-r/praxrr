<script lang="ts">
  import MediaSettingsForm from '../components/MediaSettingsForm.svelte';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import PageTitle from '#ui/meta/PageTitle.svelte';
  import RadarrIcon from '#lib/client/assets/Radarr.svg';
  import SonarrIcon from '#lib/client/assets/Sonarr.svg';
  import LidarrIcon from '#lib/client/assets/Lidarr.png';
  import type { PageData } from './$types';
  import type { ArrType } from '#shared/pcd/types.ts';

  export let data: PageData;

  let selectedArrType: ArrType | null = null;

  interface ArrTypeOption {
    value: ArrType;
    label: string;
    description: string;
    icon?: string;
  }

  const arrTypeOptions: ArrTypeOption[] = [
    {
      value: 'radarr',
      label: 'Radarr',
      description: 'Movie media settings configuration',
      icon: RadarrIcon,
    },
    {
      value: 'sonarr',
      label: 'Sonarr',
      description: 'TV series media settings configuration',
      icon: SonarrIcon,
    },
    {
      value: 'lidarr',
      label: 'Lidarr',
      description: 'Music media settings configuration',
      icon: LidarrIcon,
    },
  ];
</script>

<PageTitle parts={['New Media Settings Config', data.currentDatabase.name]} />

{#if !selectedArrType}
  <div class="grid gap-4 sm:grid-cols-2">
    {#each arrTypeOptions as option (option.value)}
      <button
        type="button"
        on:click={() => (selectedArrType = option.value)}
        class="hover:border-accent-500 dark:hover:border-accent-400 flex items-center gap-4 rounded-lg border border-neutral-200 bg-white p-6 text-left transition-colors dark:border-neutral-800 dark:bg-neutral-900"
      >
        <div class="flex h-12 w-12 items-center justify-center">
          {#if option.icon}
            <img src={option.icon} alt={option.label} class="h-10 w-10" />
          {:else}
            <div
              class="flex h-10 w-10 items-center justify-center rounded-lg bg-neutral-100 text-xs font-semibold text-neutral-600 dark:bg-neutral-800 dark:text-neutral-200"
            >
              {option.label[0].toUpperCase()}
            </div>
          {/if}
        </div>
        <div>
          <div class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            {option.label}
          </div>
          <div class="text-sm text-neutral-500 dark:text-neutral-400">
            {option.description}
          </div>
        </div>
      </button>
    {/each}
  </div>
{:else}
  <MediaSettingsForm
    mode="create"
    arrType={selectedArrType}
    databaseName={data.currentDatabase.name}
    canWriteToBase={data.canWriteToBase}
    initialData={null}
  />
{/if}

<DirtyModal />
