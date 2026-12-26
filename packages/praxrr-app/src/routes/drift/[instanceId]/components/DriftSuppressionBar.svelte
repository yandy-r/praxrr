<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { Check, Clock, X } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';
  import type { DriftDetailResponse } from '#sync/drift/responses.ts';
  import { SNOOZE_PRESETS } from '../driftDetailPage.ts';
  import { formatDateTime } from '#lib/client/utils/format.ts';

  export let suppression: DriftDetailResponse['suppression'];
  export let savingSuppression: boolean;
  export let canAcknowledge: boolean;
  export let instanceAcked: boolean;

  const dispatch = createEventDispatcher<{ acknowledgeAll: void; snooze: number; clear: void }>();
</script>

<section
  class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800"
  aria-labelledby="drift-suppression-heading"
>
  <div class="space-y-1">
    <h2 id="drift-suppression-heading" class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Alerts</h2>
    <p class="text-xs text-neutral-500 dark:text-neutral-400">
      {#if suppression.state === 'snoozed'}
        Snoozed until {formatDateTime(suppression.snoozedUntil, 'Never')} — no drift notifications or health penalty until
        then.
      {:else if suppression.state === 'acknowledged'}
        Acknowledged {formatDateTime(suppression.acknowledgedAt, 'Never')} — muted until this drift changes.
      {:else if suppression.state === 'partially_acknowledged'}
        {suppression.acknowledgedEntityKeys.length} acknowledged · {suppression.effectiveDrifted +
          suppression.effectiveMissing} still alerting.
      {:else}
        Acknowledge intentional drift or snooze alerts. Nothing on the instance changes.
      {/if}
    </p>
  </div>
  <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Drift alert suppression">
    <Button
      text="Acknowledge all"
      size="xs"
      icon={Check}
      disabled={savingSuppression || !canAcknowledge || instanceAcked}
      on:click={() => dispatch('acknowledgeAll')}
    />
    {#each SNOOZE_PRESETS as preset (preset.days)}
      <Button
        text={`Snooze ${preset.label}`}
        size="xs"
        icon={Clock}
        disabled={savingSuppression}
        on:click={() => dispatch('snooze', preset.days)}
      />
    {/each}
    <Button
      text="Clear"
      size="xs"
      variant="ghost"
      icon={X}
      disabled={savingSuppression ||
        (!instanceAcked && suppression.acknowledgedEntityKeys.length === 0 && !suppression.snoozedUntil)}
      on:click={() => dispatch('clear')}
    />
  </div>
</section>
