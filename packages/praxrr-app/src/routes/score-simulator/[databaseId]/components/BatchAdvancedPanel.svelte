<script lang="ts">
  import { tick } from 'svelte';
  import { ChevronDown, Film, Tv } from 'lucide-svelte';
  import { clickOutside } from '#lib/client/utils/clickOutside.ts';
  import { focusOutside } from '#lib/client/utils/focusOutside.ts';
  import Dropdown from '#ui/dropdown/Dropdown.svelte';
  import DropdownItem from '#ui/dropdown/DropdownItem.svelte';
  import BatchInput from './BatchInput.svelte';
  import PresetSelector from './PresetSelector.svelte';
  import ProfileComparison from './ProfileComparison.svelte';
  import RankingTable from './RankingTable.svelte';
  import type { PresetCategory, RankedRelease, ScoreOverrideMap, SimulatorProfileOption } from '../helpers.ts';
  import type { SimulateScoreResponse } from '../simulatorRequests.ts';

  export let batchRawText: string;
  export let isSimulatingBatch: boolean;
  export let parserAvailable: boolean;
  export let canClearAdvancedSection: boolean;
  export let batchSimulationStatus: string;
  export let batchSampleCategory: PresetCategory;
  export let batchSelectedProfileName: string | null;
  export let batchSelectedProfileLabel: string | null;
  export let batchPrimaryProfileDropdownOpen: boolean;
  export let batchPrimaryDropdownId: string;
  export let batchPrimaryTriggerEl: HTMLButtonElement | undefined;
  export let qualityProfileOptions: SimulatorProfileOption[];
  export let comparisonProfileName: string | null;
  export let batchSimulationResult: SimulateScoreResponse | null;
  export let rankedReleases: RankedRelease[];
  export let scoreOverrides: ScoreOverrideMap;
  export let handleBatchSimulate: () => void;
  export let clearAdvancedSection: () => void;
  export let handleBatchMediaTypeChange: (nextMediaType: PresetCategory) => void;
  export let closeBatchPrimaryDropdown: () => void;
  export let selectBatchPrimaryProfile: (profileName: string | null) => void;
  export let handlePresetSelected: (event: CustomEvent<{ titles: string[]; category: PresetCategory }>) => void;
  export let handleComparisonProfileChange: (event: CustomEvent<{ profileName: string | null }>) => void;
  export let handleReleaseSelect: (event: CustomEvent<{ id: string }>) => void;

  async function toggleBatchPrimaryDropdown(event: MouseEvent) {
    batchPrimaryProfileDropdownOpen = !batchPrimaryProfileDropdownOpen;
    if (batchPrimaryProfileDropdownOpen && event.detail === 0) {
      await tick();
      document.getElementById(batchPrimaryDropdownId)?.querySelector<HTMLElement>('[role="option"]')?.focus();
    }
  }

  function handleBatchPrimaryTriggerKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && batchPrimaryProfileDropdownOpen) {
      event.preventDefault();
      closeBatchPrimaryDropdown();
    }
  }
</script>

<div class="space-y-4">
  <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
    <BatchInput
      bind:rawText={batchRawText}
      isSimulating={isSimulatingBatch}
      {parserAvailable}
      canClear={canClearAdvancedSection}
      on:batchSimulate={handleBatchSimulate}
      on:clear={clearAdvancedSection}
    />
    <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{batchSimulationStatus}</p>

    <div class="space-y-4">
      <div class="space-y-1.5">
        <p class="text-xs font-medium text-neutral-700 dark:text-neutral-300">Batch Media Type</p>
        <div class="grid grid-cols-3 gap-2">
          <button
            type="button"
            class="inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors {batchSampleCategory ===
            'movie'
              ? 'border-accent-500 bg-accent-50 text-accent-700 dark:border-accent-400 dark:bg-accent-900/30 dark:text-accent-200'
              : 'border-neutral-300 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800'}"
            on:click={() => handleBatchMediaTypeChange('movie')}
          >
            <Film size={14} />
            Movie
          </button>
          <button
            type="button"
            class="inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors {batchSampleCategory ===
            'series'
              ? 'border-accent-500 bg-accent-50 text-accent-700 dark:border-accent-400 dark:bg-accent-900/30 dark:text-accent-200'
              : 'border-neutral-300 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800'}"
            on:click={() => handleBatchMediaTypeChange('series')}
          >
            <Tv size={14} />
            Series
          </button>
          <button
            type="button"
            class="inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors {batchSampleCategory ===
            'anime'
              ? 'border-accent-500 bg-accent-50 text-accent-700 dark:border-accent-400 dark:bg-accent-900/30 dark:text-accent-200'
              : 'border-neutral-300 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800'}"
            on:click={() => handleBatchMediaTypeChange('anime')}
          >
            <Tv size={14} />
            Anime
          </button>
        </div>
      </div>

      <div class="space-y-1.5">
        <p class="text-xs font-medium text-neutral-700 dark:text-neutral-300">Batch Primary Profile</p>
        <div
          class="relative"
          use:clickOutside={() => (batchPrimaryProfileDropdownOpen = false)}
          use:focusOutside={() => (batchPrimaryProfileDropdownOpen = false)}
        >
          <button
            type="button"
            class="inline-flex w-full items-center justify-between rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-700 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
            bind:this={batchPrimaryTriggerEl}
            aria-haspopup="listbox"
            aria-expanded={batchPrimaryProfileDropdownOpen}
            aria-controls={batchPrimaryDropdownId}
            on:click={toggleBatchPrimaryDropdown}
            on:keydown={handleBatchPrimaryTriggerKeydown}
          >
            <span class={batchSelectedProfileName ? '' : 'text-neutral-400 dark:text-neutral-500'}>
              {batchSelectedProfileLabel ?? 'Select quality profile...'}
            </span>
            <ChevronDown size={14} class="text-neutral-500 dark:text-neutral-400" />
          </button>

          {#if batchPrimaryProfileDropdownOpen}
            <Dropdown
              id={batchPrimaryDropdownId}
              role="listbox"
              label="Batch primary profile"
              onClose={closeBatchPrimaryDropdown}
              position="left"
              minWidth="100%"
            >
              <div class="max-h-80 overflow-y-auto py-1">
                <DropdownItem
                  label="No Profile"
                  role="option"
                  selected={batchSelectedProfileName === null}
                  onSelect={() => selectBatchPrimaryProfile(null)}
                />
                {#each qualityProfileOptions as profile (profile.id)}
                  <DropdownItem
                    label={profile.displayName ?? profile.name}
                    role="option"
                    selected={batchSelectedProfileName === profile.value}
                    onSelect={() => selectBatchPrimaryProfile(profile.value)}
                  />
                {/each}
              </div>
            </Dropdown>
          {/if}
        </div>
      </div>

      <PresetSelector sampleCategory={batchSampleCategory} on:presetSelected={handlePresetSelected} />
      <ProfileComparison
        qualityProfiles={qualityProfileOptions}
        primaryProfileName={batchSelectedProfileName}
        bind:comparisonProfileName
        on:comparisonProfileChange={handleComparisonProfileChange}
      />
    </div>
  </div>
  {#if batchSimulationResult || isSimulatingBatch}
    <div
      class="space-y-3 rounded-lg border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-neutral-900"
    >
      <div class="space-y-1">
        <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Batch Results</h3>
        <p class="text-xs text-neutral-500 dark:text-neutral-400">
          Ranked results for the release titles in the batch input.
        </p>
      </div>
      <RankingTable
        {rankedReleases}
        comparisonActive={comparisonProfileName !== null}
        isSimulating={isSimulatingBatch}
        simulationResult={batchSimulationResult}
        selectedProfileName={batchSelectedProfileName}
        selectedProfileLabel={batchSelectedProfileLabel}
        overrides={scoreOverrides}
        on:releaseSelect={handleReleaseSelect}
      />
    </div>
  {/if}
</div>
