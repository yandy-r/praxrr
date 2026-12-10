<script lang="ts">
  import { onMount } from 'svelte';
  import { browser } from '$app/env';
  import { page } from '#stores/page.ts';
  import { uniqueId } from '#lib/client/utils/uniqueId.ts';
  import DisclosureSection from '#ui/form/DisclosureSection.svelte';
  import { SS_ADVANCED_OPTIONS } from '#shared/disclosure/sectionKeys.ts';
  import { alertStore } from '#lib/client/alerts/store.ts';
  import {
    getSelectedProfileScore,
    parseBatchTitles,
    buildRankingFromResults,
    buildComparisonResult,
    resolveReleaseTypeForPresetCategory,
  } from './helpers';
  import type { ComparisonResult, RankedRelease, SimulatorProfileOption } from './helpers';
  import type { ScoreOverrideMap } from './helpers';
  import SimulatorToolbar from './components/SimulatorToolbar.svelte';
  import SingleSimulationPanel from './components/SingleSimulationPanel.svelte';
  import BatchAdvancedPanel from './components/BatchAdvancedPanel.svelte';
  import { getRandomPresetTitleForCategory } from './presets';
  import type { PageData } from './$types';
  import type { PresetCategory } from './helpers';
  import { copyShareLink, parseUrlState } from './urlState';
  import type { ShareLinkMode, SimulatorUrlState } from './urlState';

  import { SIMULATION_REQUEST_TIMEOUT_MS, generateReleaseId, resolveProfileLabel } from './simulatorUtils';
  import type { ArrType, SimulateScoreResponse } from './simulatorUtils';

  export let data: PageData;

  let releaseTitle = '';
  let singleSampleCategory: PresetCategory = 'movie';
  let selectedProfileName: string | null = null;
  let singleSimulationResult: SimulateScoreResponse | null = null;
  let batchSimulationResult: SimulateScoreResponse | null = null;
  let isSimulatingSingle = false;
  let isSimulatingBatch = false;
  let singleSimulationStatus = '';
  let batchSimulationStatus = '';
  let singleSimulationRequestToken = 0;
  let batchSimulationRequestToken = 0;
  let activeSingleSimulationAbortController: AbortController | null = null;
  let activeBatchSimulationAbortController: AbortController | null = null;
  let parserAvailable = data.parserAvailable;

  // Phase 2 state
  let batchRawText = '';
  let batchSampleCategory: PresetCategory = 'movie';
  let batchSelectedProfileName: string | null = null;
  let batchPrimaryProfileDropdownOpen = false;
  const batchPrimaryDropdownId = uniqueId('batch-profile-dropdown');
  let batchPrimaryTriggerEl: HTMLButtonElement | undefined;
  let comparisonProfileName: string | null = null;
  let selectedReleaseId: string | null = null;
  let scoreOverrides: ScoreOverrideMap = {};

  $: tabs = data.databases.map((db) => ({
    label: db.name,
    href: `/score-simulator/${db.id}`,
    active: db.id === data.currentDatabase.id,
  }));

  $: qualityProfileOptions = data.qualityProfiles.map((profile): SimulatorProfileOption => ({
    id: profile.id,
    name: profile.name,
    value: profile.value ?? `pcd:${encodeURIComponent(profile.name)}`,
    displayName: profile.displayName ?? profile.name,
  }));
  $: selectedProfileLabel = resolveProfileLabel(qualityProfileOptions, selectedProfileName);
  $: comparisonProfileLabel = resolveProfileLabel(qualityProfileOptions, comparisonProfileName);
  $: batchSelectedProfileLabel = resolveProfileLabel(qualityProfileOptions, batchSelectedProfileName);

  $: selectedProfileScore = getSelectedProfileScore(singleSimulationResult, selectedProfileName);
  $: canClearMainSection =
    releaseTitle.trim().length > 0 ||
    singleSampleCategory !== 'movie' ||
    selectedProfileName !== null ||
    singleSimulationResult !== null;
  $: canClearAdvancedSection =
    batchRawText.trim().length > 0 ||
    batchSampleCategory !== 'movie' ||
    batchSelectedProfileName !== null ||
    comparisonProfileName !== null ||
    batchSimulationResult !== null;

  // Batch reactive state
  $: batchTitles = parseBatchTitles(batchRawText, batchSampleCategory);
  $: rankedReleases = batchSimulationResult
    ? buildRankingFromResults(
        batchSimulationResult.results,
        batchSelectedProfileName ?? '',
        comparisonProfileName,
        Object.keys(scoreOverrides).length > 0 ? scoreOverrides : undefined
      )
    : ([] as RankedRelease[]);
  $: comparisonResult =
    comparisonProfileName && singleSimulationResult?.results?.[0] && selectedProfileName
      ? buildComparisonResult(
          singleSimulationResult.results[0],
          selectedProfileName,
          comparisonProfileName,
          Object.keys(scoreOverrides).length > 0 ? scoreOverrides : undefined
        )
      : (null as ComparisonResult | null);
  $: overrideCount = Object.keys(scoreOverrides).length;
  $: hasActiveOverrides = overrideCount > 0;
  $: showQuickStartPanel =
    releaseTitle.trim().length === 0 && selectedProfileName === null && singleSimulationResult === null;
  function resolveSingleProfileNames(): string[] {
    return [selectedProfileName, comparisonProfileName].filter((name): name is string => name !== null);
  }

  function resolveBatchProfileNames(): string[] {
    return [batchSelectedProfileName, comparisonProfileName].filter((name): name is string => name !== null);
  }

  function hasQualityProfile(profileName: string): boolean {
    return qualityProfileOptions.some((profile) => profile.value === profileName);
  }

  onMount(() => {
    if (!browser) return;

    const urlState = parseUrlState(new URLSearchParams($page.url.search));
    let hasAnyUrlState = false;
    let hasTitleFromUrl = false;
    let hasProfileFromUrl = false;

    if (urlState.title) {
      releaseTitle = urlState.title;
      hasAnyUrlState = true;
      hasTitleFromUrl = true;
    }

    if (urlState.mediaType) {
      singleSampleCategory = urlState.mediaType;
      hasAnyUrlState = true;
    }

    if (urlState.profile) {
      hasAnyUrlState = true;
      if (hasQualityProfile(urlState.profile)) {
        selectedProfileName = urlState.profile;
        hasProfileFromUrl = true;
      } else {
        alertStore.add('warning', 'Profile from URL not found in this database.');
      }
    }

    if (urlState.compare) {
      hasAnyUrlState = true;
      if (hasQualityProfile(urlState.compare)) {
        comparisonProfileName = urlState.compare;
      } else {
        alertStore.add('warning', 'Comparison profile from URL not found in this database.');
      }
    }

    if (urlState.batch) {
      hasAnyUrlState = true;
      batchRawText = urlState.batch.join('\n');
    }

    if (urlState.batchMediaType) {
      hasAnyUrlState = true;
      batchSampleCategory = urlState.batchMediaType;
    }

    if (urlState.overrides) {
      hasAnyUrlState = true;
      scoreOverrides = { ...urlState.overrides };
    }

    const shouldSimulateFromUrl = hasTitleFromUrl && hasProfileFromUrl;

    if (!parserAvailable) {
      alertStore.add('warning', 'Parser service unavailable...', 0);
    }

    let destroyed = false;
    let parserHealthInterval: ReturnType<typeof setInterval> | undefined;
    const initialize = async () => {
      await refreshParserAvailability();
      if (destroyed) return;
      const shouldSimulateFromCurrentState =
        shouldSimulateFromUrl || (!hasAnyUrlState && releaseTitle.trim().length > 0 && selectedProfileName !== null);
      if (shouldSimulateFromCurrentState) {
        await simulateSingle();
      }
      if (destroyed) return;

      parserHealthInterval = setInterval(() => {
        if (!parserAvailable) {
          void refreshParserAvailability();
        }
      }, 3000);
    };
    void initialize();

    return () => {
      destroyed = true;
      singleSimulationRequestToken++;
      batchSimulationRequestToken++;
      cancelSingleSimulationRequest();
      cancelBatchSimulationRequest();
      clearInterval(parserHealthInterval);
    };
  });

  async function simulateSingle() {
    const title = releaseTitle.trim();
    const profileNames = resolveSingleProfileNames();
    if (!title || !selectedProfileName) {
      cancelSingleSimulationRequest();
      isSimulatingSingle = false;
      singleSimulationResult = null;
      singleSimulationStatus = '';
      return;
    }

    const { requestToken, abortController, timeout } = createSingleSimulationRequestContext();
    singleSimulationResult = null;
    singleSimulationStatus = 'Simulation running…';
    const releaseType = resolveReleaseTypeForPresetCategory(singleSampleCategory);
    const arrType: ArrType = singleSampleCategory === 'movie' ? 'radarr' : 'sonarr';

    try {
      const response = await fetch('/api/v1/simulate/score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: abortController.signal,
        body: JSON.stringify({
          databaseId: data.currentDatabase.id,
          releases: [{ id: generateReleaseId(), title, type: releaseType }],
          profileNames,
          arrType,
        }),
      });

      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        const message = errorBody?.error ?? `Simulation failed (HTTP ${response.status})`;
        throw new Error(message);
      }

      const result = (await response.json()) as SimulateScoreResponse;
      if (requestToken !== singleSimulationRequestToken) {
        return;
      }

      parserAvailable = result.parserAvailable;
      singleSimulationResult = result;
      singleSimulationStatus = 'Simulation complete.';
    } catch (err) {
      if (requestToken !== singleSimulationRequestToken) {
        return;
      }

      if (err instanceof DOMException && err.name === 'AbortError') {
        singleSimulationStatus = 'Simulation timed out. Your input was preserved.';
        alertStore.add('error', singleSimulationStatus);
        return;
      }

      console.error('Score simulation failed:', err);
      singleSimulationStatus = err instanceof Error ? err.message : 'Failed to run score simulation.';
      alertStore.add('error', singleSimulationStatus);
    } finally {
      finalizeSingleSimulationRequest(requestToken, abortController, timeout);
    }
  }

  async function simulateBatch(override?: { titles: ReturnType<typeof parseBatchTitles>; category: PresetCategory }) {
    const titles = override?.titles ?? batchTitles;
    const effectiveMediaType = override?.category ?? batchSampleCategory;
    const profileNames = resolveBatchProfileNames();

    if (profileNames.length === 0 || titles.length === 0) {
      cancelBatchSimulationRequest();
      isSimulatingBatch = false;
      batchSimulationResult = null;
      batchSimulationStatus = '';
      return;
    }

    const { requestToken, abortController, timeout } = createBatchSimulationRequestContext();
    batchSimulationResult = null;
    batchSimulationStatus = 'Batch simulation running…';
    selectedReleaseId = null;
    const arrType: ArrType = effectiveMediaType === 'movie' ? 'radarr' : 'sonarr';

    try {
      const response = await fetch('/api/v1/simulate/score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: abortController.signal,
        body: JSON.stringify({
          databaseId: data.currentDatabase.id,
          releases: titles,
          profileNames,
          arrType,
        }),
      });

      if (!response.ok) {
        const errorBody = await response.json().catch(() => null);
        const message = errorBody?.error ?? `Simulation failed (HTTP ${response.status})`;
        throw new Error(message);
      }

      const result = (await response.json()) as SimulateScoreResponse;
      if (requestToken !== batchSimulationRequestToken) {
        return;
      }

      parserAvailable = result.parserAvailable;
      batchSimulationResult = result;
      batchSimulationStatus = 'Batch simulation complete.';
    } catch (err) {
      if (requestToken !== batchSimulationRequestToken) {
        return;
      }

      if (err instanceof DOMException && err.name === 'AbortError') {
        batchSimulationStatus = 'Batch simulation timed out. Your input was preserved.';
        alertStore.add('error', batchSimulationStatus);
        return;
      }

      console.error('Batch simulation failed:', err);
      batchSimulationStatus = err instanceof Error ? err.message : 'Failed to run batch simulation.';
      alertStore.add('error', batchSimulationStatus);
    } finally {
      finalizeBatchSimulationRequest(requestToken, abortController, timeout);
    }
  }

  function cancelSingleSimulationRequest() {
    if (!activeSingleSimulationAbortController) {
      return;
    }

    activeSingleSimulationAbortController.abort();
    activeSingleSimulationAbortController = null;
  }

  function cancelBatchSimulationRequest() {
    if (!activeBatchSimulationAbortController) {
      return;
    }

    activeBatchSimulationAbortController.abort();
    activeBatchSimulationAbortController = null;
  }

  function createSingleSimulationRequestContext(): {
    requestToken: number;
    abortController: AbortController;
    timeout: ReturnType<typeof setTimeout>;
  } {
    cancelSingleSimulationRequest();
    const requestToken = ++singleSimulationRequestToken;
    const abortController = new AbortController();
    const timeout = setTimeout(() => {
      abortController.abort();
    }, SIMULATION_REQUEST_TIMEOUT_MS);

    activeSingleSimulationAbortController = abortController;
    isSimulatingSingle = true;

    return { requestToken, abortController, timeout };
  }

  function createBatchSimulationRequestContext(): {
    requestToken: number;
    abortController: AbortController;
    timeout: ReturnType<typeof setTimeout>;
  } {
    cancelBatchSimulationRequest();
    const requestToken = ++batchSimulationRequestToken;
    const abortController = new AbortController();
    const timeout = setTimeout(() => {
      abortController.abort();
    }, SIMULATION_REQUEST_TIMEOUT_MS);

    activeBatchSimulationAbortController = abortController;
    isSimulatingBatch = true;

    return { requestToken, abortController, timeout };
  }

  function finalizeSingleSimulationRequest(
    requestToken: number,
    abortController: AbortController,
    timeout: ReturnType<typeof setTimeout>
  ) {
    clearTimeout(timeout);
    if (activeSingleSimulationAbortController === abortController) {
      activeSingleSimulationAbortController = null;
    }

    if (requestToken === singleSimulationRequestToken) {
      isSimulatingSingle = false;
    }
  }

  function finalizeBatchSimulationRequest(
    requestToken: number,
    abortController: AbortController,
    timeout: ReturnType<typeof setTimeout>
  ) {
    clearTimeout(timeout);
    if (activeBatchSimulationAbortController === abortController) {
      activeBatchSimulationAbortController = null;
    }

    if (requestToken === batchSimulationRequestToken) {
      isSimulatingBatch = false;
    }
  }

  async function refreshParserAvailability() {
    try {
      const response = await fetch('/api/v1/parser/health');
      if (!response.ok) {
        return;
      }

      const payload = (await response.json()) as { parserAvailable?: boolean };
      if (typeof payload.parserAvailable === 'boolean') {
        parserAvailable = payload.parserAvailable;
      }
    } catch (err) {
      console.debug('Parser health check failed:', err);
    }
  }

  function handleReleaseInput() {
    void simulateSingle();
  }

  function handleProfileChange(event: CustomEvent<{ profileName: string | null }>) {
    selectedProfileName = event.detail.profileName;
    void simulateSingle();
  }

  function handleTryExampleRelease() {
    const selectedCategory = singleSampleCategory;
    const randomExampleTitle = getRandomPresetTitleForCategory(selectedCategory);
    if (!randomExampleTitle) {
      return;
    }

    releaseTitle = randomExampleTitle;
  }

  function handleBatchSimulate() {
    void simulateBatch();
  }

  function handlePresetSelected(event: CustomEvent<{ titles: string[]; category: PresetCategory }>) {
    batchRawText = event.detail.titles.join('\n');
    batchSampleCategory = event.detail.category;
    selectedReleaseId = null;
    // batchTitles is a reactive declaration and won't recompute until after the
    // current synchronous execution completes. Compute the fresh titles eagerly
    // from the values we are about to set so simulateBatch() never reads stale
    // data from the previous preset/media-type combination.
    const freshTitles = parseBatchTitles(batchRawText, batchSampleCategory);
    void simulateBatch({ titles: freshTitles, category: batchSampleCategory });
  }

  function handleBatchMediaTypeChange(nextMediaType: PresetCategory) {
    if (batchSampleCategory === nextMediaType) {
      return;
    }

    batchSampleCategory = nextMediaType;
    selectedReleaseId = null;
    if (batchSimulationResult) {
      // batchTitles is reactive and won't have recomputed yet at this point,
      // so compute the fresh titles eagerly and pass them as an override.
      const freshTitles = parseBatchTitles(batchRawText, nextMediaType);
      void simulateBatch({ titles: freshTitles, category: nextMediaType });
    }
  }

  function closeBatchPrimaryDropdown() {
    batchPrimaryProfileDropdownOpen = false;
    batchPrimaryTriggerEl?.focus();
  }

  function selectBatchPrimaryProfile(profileName: string | null) {
    batchSelectedProfileName = profileName;
    closeBatchPrimaryDropdown();
    selectedReleaseId = null;
    if (batchSimulationResult) {
      void simulateBatch();
    }
  }

  function handleComparisonProfileChange(event: CustomEvent<{ profileName: string | null }>) {
    comparisonProfileName = event.detail.profileName;
    if (singleSimulationResult) {
      void simulateSingle();
    }

    if (batchSimulationResult) {
      void simulateBatch();
    }
  }

  function handleReleaseSelect(event: CustomEvent<{ id: string }>) {
    selectedReleaseId = event.detail.id;
  }

  function buildShareState(): SimulatorUrlState {
    return {
      title: releaseTitle.trim() || undefined,
      mediaType: singleSampleCategory,
      profile: selectedProfileName ?? undefined,
      compare: comparisonProfileName ?? undefined,
      batch: batchTitles.map((title) => title.title),
      batchMediaType: batchSampleCategory,
      overrides: hasActiveOverrides ? scoreOverrides : undefined,
    };
  }

  async function handleCopyLink(mode: ShareLinkMode) {
    const copyLabel = mode === 'safe' ? 'Safe link' : 'Full link';
    try {
      const shareState: SimulatorUrlState = {
        ...buildShareState(),
      };

      const { success, truncated } = await copyShareLink(shareState, `${window.location.origin}${$page.url.pathname}`, {
        mode,
      });
      if (!success) {
        alertStore.add('info', 'Could not copy to clipboard. Copy URL from the address bar.');
        return;
      }

      if (truncated) {
        alertStore.add('warning', `${copyLabel} copied. Some state was omitted to fit URL limits.`);
        return;
      }

      alertStore.add('success', `${copyLabel} copied to clipboard.`);
    } catch {
      alertStore.add('error', `Failed to generate ${copyLabel.toLowerCase()}.`);
    }
  }

  function clearMainSection() {
    cancelSingleSimulationRequest();
    releaseTitle = '';
    singleSampleCategory = 'movie';
    selectedProfileName = null;
    singleSimulationResult = null;
    selectedReleaseId = null;
    isSimulatingSingle = false;
    singleSimulationStatus = '';
  }

  function clearAdvancedSection() {
    cancelBatchSimulationRequest();
    batchRawText = '';
    batchSampleCategory = 'movie';
    batchSelectedProfileName = null;
    comparisonProfileName = null;
    batchSimulationResult = null;
    selectedReleaseId = null;
    isSimulatingBatch = false;
    batchSimulationStatus = '';
  }
</script>

<svelte:head>
  <title>Score Simulator - {data.currentDatabase.name} - Praxrr</title>
</svelte:head>

<div class="space-y-6 px-4 pt-4 pb-8 md:px-8">
  <SimulatorToolbar {tabs} onCopyLink={handleCopyLink} />

  <DisclosureSection
    sectionKey={SS_ADVANCED_OPTIONS}
    initialMode="basic"
    sectionTitle="Batch & Comparison"
    sectionHint="Batch input, preset examples, and profile comparison."
    showAdvancedLabel="Show Advanced"
    hideAdvancedLabel="Hide Advanced"
  >
    <SingleSimulationPanel
      bind:releaseTitle
      bind:singleSampleCategory
      bind:selectedProfileName
      {qualityProfileOptions}
      {isSimulatingSingle}
      {parserAvailable}
      {canClearMainSection}
      {showQuickStartPanel}
      {singleSimulationStatus}
      {hasActiveOverrides}
      {overrideCount}
      {selectedProfileScore}
      bind:scoreOverrides
      {comparisonResult}
      {comparisonProfileLabel}
      {selectedProfileLabel}
      {singleSimulationResult}
      {handleReleaseInput}
      {handleProfileChange}
      {handleTryExampleRelease}
      {clearMainSection}
    />

    <svelte:fragment slot="advanced">
      <BatchAdvancedPanel
        bind:batchRawText
        {isSimulatingBatch}
        {parserAvailable}
        {canClearAdvancedSection}
        {batchSimulationStatus}
        {batchSampleCategory}
        {batchSelectedProfileName}
        {batchSelectedProfileLabel}
        bind:batchPrimaryProfileDropdownOpen
        {batchPrimaryDropdownId}
        bind:batchPrimaryTriggerEl
        {qualityProfileOptions}
        bind:comparisonProfileName
        {batchSimulationResult}
        {rankedReleases}
        {scoreOverrides}
        {handleBatchSimulate}
        {clearAdvancedSection}
        {handleBatchMediaTypeChange}
        {closeBatchPrimaryDropdown}
        {selectBatchPrimaryProfile}
        {handlePresetSelected}
        {handleComparisonProfileChange}
        {handleReleaseSelect}
      />
    </svelte:fragment>
  </DisclosureSection>
</div>
