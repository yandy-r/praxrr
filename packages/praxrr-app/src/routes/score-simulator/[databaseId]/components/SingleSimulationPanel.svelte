<script lang="ts">
  import ReleaseInput from './ReleaseInput.svelte';
  import SimulationResults from './SimulationResults.svelte';
  import ScoreBreakdown from './ScoreBreakdown.svelte';
  import ComparisonView from './ComparisonView.svelte';
  import WhatIfOverridesBanner from './WhatIfOverridesBanner.svelte';
  import { createScoreOverrideEntry } from '../helpers.ts';
  import type { ComparisonResult, PresetCategory, ScoreOverrideMap, SimulatorProfileOption } from '../helpers.ts';
  import type { SimulateProfileScore, SimulateScoreResponse } from '../simulatorRequests.ts';

  export let releaseTitle: string;
  export let singleSampleCategory: PresetCategory;
  export let selectedProfileName: string | null;
  export let qualityProfileOptions: SimulatorProfileOption[];
  export let isSimulatingSingle: boolean;
  export let parserAvailable: boolean;
  export let canClearMainSection: boolean;
  export let showQuickStartPanel: boolean;
  export let singleSimulationStatus: string;
  export let hasActiveOverrides: boolean;
  export let overrideCount: number;
  export let selectedProfileScore: SimulateProfileScore | null;
  export let scoreOverrides: ScoreOverrideMap;
  export let comparisonResult: ComparisonResult | null;
  export let comparisonProfileLabel: string | null;
  export let selectedProfileLabel: string | null;
  export let singleSimulationResult: SimulateScoreResponse | null;
  export let handleReleaseInput: () => void;
  export let handleProfileChange: (event: CustomEvent<{ profileName: string | null }>) => void;
  export let handleTryExampleRelease: () => void;
  export let clearMainSection: () => void;

  function handleOverrideChange(cfName: string, score: number) {
    const normalizedEntry = createScoreOverrideEntry(cfName, score);
    if (!normalizedEntry) {
      handleOverrideReset(cfName);
      return;
    }

    scoreOverrides = {
      ...scoreOverrides,
      [normalizedEntry[0]]: normalizedEntry[1],
    };
  }

  function handleOverrideReset(cfName: string) {
    if (!Object.hasOwn(scoreOverrides, cfName)) {
      return;
    }

    const { [cfName]: _removedOverride, ...remainingOverrides } = scoreOverrides;
    scoreOverrides = remainingOverrides;
  }

  function handleOverrideResetAll() {
    if (!hasActiveOverrides) {
      return;
    }

    scoreOverrides = {};
  }
</script>

<div class="grid grid-cols-1 gap-6 lg:grid-cols-[2fr_3fr]">
  <div class="min-w-0 space-y-4">
    <ReleaseInput
      bind:title={releaseTitle}
      bind:sampleCategory={singleSampleCategory}
      bind:selectedProfileName
      qualityProfiles={qualityProfileOptions}
      isSimulating={isSimulatingSingle}
      {parserAvailable}
      canClear={canClearMainSection}
      showQuickStart={showQuickStartPanel}
      on:input={handleReleaseInput}
      on:profileChange={handleProfileChange}
      on:tryExampleRelease={handleTryExampleRelease}
      on:clear={clearMainSection}
    />
    <p class="sr-only" role="status" aria-live="polite" aria-atomic="true">{singleSimulationStatus}</p>

    {#if hasActiveOverrides}
      <WhatIfOverridesBanner {overrideCount} onResetAll={handleOverrideResetAll} />
    {/if}

    <ScoreBreakdown
      profileScore={selectedProfileScore}
      overrides={scoreOverrides}
      onOverrideChange={handleOverrideChange}
      onOverrideReset={handleOverrideReset}
      onOverrideResetAll={handleOverrideResetAll}
    />

    {#if comparisonResult && comparisonProfileLabel && selectedProfileLabel}
      <ComparisonView
        {comparisonResult}
        profileALabel={selectedProfileLabel}
        profileBLabel={comparisonProfileLabel}
        overrides={scoreOverrides}
      />
    {/if}
  </div>

  <div class="min-w-0">
    <SimulationResults
      result={singleSimulationResult}
      {selectedProfileName}
      {selectedProfileLabel}
      isSimulating={isSimulatingSingle}
    />
  </div>
</div>
