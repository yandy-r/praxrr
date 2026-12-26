<script lang="ts">
  import {
    BACKOFF_SETTING_LIMITS,
    DEFAULT_BACKOFF_SETTINGS,
    resolveBackoffSettings,
    type FilterBackoffSettings,
  } from '#shared/upgrades/backoff.ts';
  import NumberInput from '#ui/form/NumberInput.svelte';
  import Toggle from '#ui/toggle/Toggle.svelte';

  export let filterId: string;
  /** Absent on filters that never changed them; the defaults are shown */
  export let settings: FilterBackoffSettings | undefined = undefined;
  export let onChange: ((settings: FilterBackoffSettings) => void) | undefined = undefined;

  const MINUTES_PER_HOUR = 60;
  const { emptyRunThreshold: thresholdLimits, maxMultiplier: multiplierLimits } = BACKOFF_SETTING_LIMITS;
  const minHours = BACKOFF_SETTING_LIMITS.maxDelayMinutes.min / MINUTES_PER_HOUR;
  const maxHours = BACKOFF_SETTING_LIMITS.maxDelayMinutes.max / MINUTES_PER_HOUR;

  let enabled: boolean;
  let threshold: number | undefined;
  let multiplier: number | undefined;
  let hours: number | undefined;
  $: syncFromSettings(settings);

  function syncFromSettings(source: FilterBackoffSettings | undefined) {
    const resolved = resolveBackoffSettings(source);
    enabled = resolved.enabled;
    threshold = resolved.emptyRunThreshold;
    multiplier = resolved.maxMultiplier;
    hours = resolved.maxDelayMinutes / MINUTES_PER_HOUR;
  }

  // Clearing a field emits undefined; that restores its default.
  function emit() {
    threshold = Math.round(threshold ?? DEFAULT_BACKOFF_SETTINGS.emptyRunThreshold);
    multiplier = Math.round(multiplier ?? DEFAULT_BACKOFF_SETTINGS.maxMultiplier);
    hours = hours ?? DEFAULT_BACKOFF_SETTINGS.maxDelayMinutes / MINUTES_PER_HOUR;
    const next: FilterBackoffSettings = {
      enabled,
      emptyRunThreshold: threshold,
      maxMultiplier: multiplier,
      maxDelayMinutes: Math.round(hours * MINUTES_PER_HOUR),
    };
    // Number inputs also emit on blur; leaving one untouched must not mark the page dirty.
    const current = resolveBackoffSettings(settings);
    const changed = (Object.keys(next) as (keyof FilterBackoffSettings)[]).some((key) => next[key] !== current[key]);
    if (changed) onChange?.(next);
  }
</script>

<div class="rounded-lg border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-neutral-800/50">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h3 class="text-sm font-medium text-neutral-700 dark:text-neutral-300">Backoff</h3>
      <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
        Wait longer between runs when this filter keeps finding nothing. Changing these settings resets its current
        backoff.
      </p>
    </div>
    <Toggle
      checked={enabled}
      label={enabled ? 'Backoff on' : 'Backoff off'}
      color={enabled ? 'green' : 'neutral'}
      on:change={(e) => {
        enabled = e.detail;
        emit();
      }}
    />
  </div>

  {#if enabled}
    <div class="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
      <div>
        <label
          for="backoff-threshold-{filterId}"
          class="block text-sm font-medium text-neutral-600 dark:text-neutral-400"
        >
          Empty runs
        </label>
        <div class="mt-1">
          <NumberInput
            name="backoff-threshold-{filterId}"
            bind:value={threshold}
            min={thresholdLimits.min}
            max={thresholdLimits.max}
            font="mono"
            responsive
            on:change={emit}
          />
        </div>
        <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">Empty runs in a row before backing off</p>
      </div>
      <div>
        <label
          for="backoff-multiplier-{filterId}"
          class="block text-sm font-medium text-neutral-600 dark:text-neutral-400"
        >
          Max multiplier
        </label>
        <div class="mt-1">
          <NumberInput
            name="backoff-multiplier-{filterId}"
            bind:value={multiplier}
            min={multiplierLimits.min}
            max={multiplierLimits.max}
            font="mono"
            responsive
            on:change={emit}
          />
        </div>
        <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">Longest wait, as a multiple of the schedule</p>
      </div>
      <div>
        <label for="backoff-hours-{filterId}" class="block text-sm font-medium text-neutral-600 dark:text-neutral-400">
          Max wait (hours)
        </label>
        <div class="mt-1">
          <NumberInput
            name="backoff-hours-{filterId}"
            bind:value={hours}
            min={minHours}
            max={maxHours}
            font="mono"
            responsive
            on:change={emit}
          />
        </div>
        <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
          Longest wait in hours; the shorter of the two caps applies
        </p>
      </div>
    </div>
  {/if}
</div>
