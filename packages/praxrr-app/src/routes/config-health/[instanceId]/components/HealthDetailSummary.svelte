<script lang="ts">
  import Card from '#ui/card/Card.svelte';
  import CardGrid from '#ui/card/CardGrid.svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import CollapsibleCard from '#ui/card/CollapsibleCard.svelte';
  import NarrationBlock from '#lib/client/ui/narration/NarrationBlock.svelte';
  import { HEALTH_BAND_LABEL, HEALTH_BAND_TEXT_CLASS, bandVariant } from '#ui/health/healthStatus.ts';
  import type { ConfigHealthDetailResponse } from '#server/health/responses.ts';
  import { formatContribution, formatScore } from '../detailHelpers.ts';
  import { formatDateTime } from '#lib/client/utils/format.ts';

  export let detail: ConfigHealthDetailResponse;
  export let verbose: boolean;
</script>

<div class="flex flex-wrap items-center gap-4 text-xs text-neutral-500 dark:text-neutral-400">
  <span>
    Overall score
    <span class="ml-1 text-base font-bold {HEALTH_BAND_TEXT_CLASS[detail.overall.band]}">
      {detail.overall.band === 'unknown' ? '—' : detail.overall.score}
    </span>
  </span>
  <span>Engine v{detail.engineVersion}</span>
  <span>Scored {formatDateTime(detail.generatedAt, 'Never')}</span>
</div>

<!-- Overall criteria contributions -->
<section class="space-y-3">
  <h2 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Overall breakdown</h2>
  <CardGrid columns={4}>
    {#each detail.overall.criteria as criterion (criterion.id)}
      <Card>
        <p class="text-xs font-medium tracking-wide text-neutral-500 uppercase dark:text-neutral-400">
          {criterion.label}
        </p>
        <p class="mt-1 text-2xl font-bold text-neutral-900 dark:text-neutral-50">
          {formatScore(criterion.score)}
        </p>
        <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{formatContribution(criterion)}</p>
      </Card>
    {/each}
  </CardGrid>
</section>

<!-- Suggestions -->
{#if detail.overall.suggestions.length > 0}
  <CollapsibleCard title="Suggestions" description="Non-judgemental remediation hints for this instance.">
    <div class="space-y-3">
      <div class="flex justify-end">
        <button
          type="button"
          class="text-accent-600 dark:text-accent-500 text-xs font-medium hover:underline"
          on:click={() => (verbose = !verbose)}
        >
          {verbose ? 'Hide details' : 'Show details'}
        </button>
      </div>
      {#each detail.overall.suggestions as suggestion (suggestion.headline)}
        <NarrationBlock line={suggestion} {verbose} />
      {/each}
    </div>
  </CollapsibleCard>
{/if}

<!-- Per-profile breakdown -->
{#if detail.profiles.length > 0}
  <section class="space-y-3">
    <h2 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
      Profiles <span class="text-neutral-500 dark:text-neutral-400">({detail.profiles.length})</span>
    </h2>
    <div class="space-y-3">
      {#each detail.profiles as profile (profile.name)}
        <Card>
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-3">
              <span class="font-medium text-neutral-900 dark:text-neutral-100">{profile.name}</span>
              <Badge variant={bandVariant(profile.band)}>{HEALTH_BAND_LABEL[profile.band]}</Badge>
            </div>
            <span class="text-sm font-bold {HEALTH_BAND_TEXT_CLASS[profile.band]}">
              {profile.band === 'unknown' ? '—' : profile.score}
            </span>
          </div>
          <div class="mt-3 flex flex-wrap gap-2">
            {#each profile.criteria as criterion (criterion.id)}
              <span
                class="inline-flex items-center gap-1.5 rounded border border-neutral-200 px-2 py-1 text-xs text-neutral-600 dark:border-neutral-700 dark:text-neutral-300"
              >
                <span class="font-medium text-neutral-900 dark:text-neutral-100">{criterion.label}</span>
                <span class="text-neutral-500 dark:text-neutral-400">{formatContribution(criterion)}</span>
              </span>
            {/each}
          </div>
        </Card>
      {/each}
    </div>
  </section>
{/if}
