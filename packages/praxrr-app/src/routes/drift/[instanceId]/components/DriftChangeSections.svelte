<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { BellOff, Check } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';
  import DriftFieldDiff from '#ui/drift/DriftFieldDiff.svelte';
  import NarrationBlock from '#ui/narration/NarrationBlock.svelte';
  import { narrateDriftEntity } from '#shared/narration/index.ts';
  import type { NarrationLevel } from '#shared/narration/index.ts';
  import type { DriftDetailResponse } from '#sync/drift/responses.ts';
  import { changeId, isAcknowledgeable } from '../driftDetailPage.ts';

  export let detail: DriftDetailResponse;
  export let instanceAcked: boolean;
  export let ackedKeys: Set<string>;
  export let canAcknowledge: boolean;
  export let savingSuppression: boolean;
  export let level: NarrationLevel;
  export let verbose: boolean;

  const dispatch = createEventDispatcher<{ toggleAck: string }>();

  function toggleEntityAck(key: string) {
    dispatch('toggleAck', key);
  }
</script>

{#if detail.drift.length === 0 && detail.missing.length === 0 && detail.unmanaged.length === 0 && detail.prune.length === 0}
  <div
    class="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-900/20 dark:text-emerald-200"
  >
    No drift detected — this instance matches the resolved PCD state.
  </div>
{/if}

{#if detail.drift.length > 0}
  <section class="space-y-3">
    <h2 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
      Drifted <span class="text-neutral-500 dark:text-neutral-400">({detail.drift.length})</span>
    </h2>
    <div class="space-y-3">
      {#each detail.drift as change (changeId(change))}
        {@const acked = instanceAcked || ackedKeys.has(change.key)}
        <div class="space-y-2 {acked ? 'opacity-60' : ''}">
          <div class="flex items-start justify-between gap-3">
            <NarrationBlock line={narrateDriftEntity(change, detail.arrType, level)} {verbose} />
            {#if canAcknowledge && isAcknowledgeable(change)}
              <Button
                text={ackedKeys.has(change.key) ? 'Acknowledged' : 'Acknowledge'}
                size="xs"
                variant="ghost"
                icon={ackedKeys.has(change.key) ? Check : BellOff}
                aria-pressed={ackedKeys.has(change.key)}
                title={instanceAcked
                  ? 'The whole instance is acknowledged'
                  : ackedKeys.has(change.key)
                    ? `Stop acknowledging ${change.name}`
                    : `Acknowledge ${change.name}`}
                disabled={savingSuppression || instanceAcked}
                on:click={() => toggleEntityAck(change.key)}
              />
            {/if}
          </div>
          <DriftFieldDiff {change} />
        </div>
      {/each}
    </div>
  </section>
{/if}

{#if detail.missing.length > 0}
  <section class="space-y-3">
    <h2 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
      Missing <span class="text-neutral-500 dark:text-neutral-400">({detail.missing.length})</span>
    </h2>
    <p class="text-xs text-neutral-500 dark:text-neutral-400">
      Managed entities absent on this instance — a sync would create them.
    </p>
    <div class="space-y-2">
      {#each detail.missing as change (changeId(change))}
        {@const acked = instanceAcked || ackedKeys.has(change.key)}
        <div class="space-y-2 {acked ? 'opacity-60' : ''}">
          <div class="flex items-start justify-between gap-3">
            <NarrationBlock line={narrateDriftEntity(change, detail.arrType, level)} {verbose} />
            {#if canAcknowledge && isAcknowledgeable(change)}
              <Button
                text={ackedKeys.has(change.key) ? 'Acknowledged' : 'Acknowledge'}
                size="xs"
                variant="ghost"
                icon={ackedKeys.has(change.key) ? Check : BellOff}
                aria-pressed={ackedKeys.has(change.key)}
                title={instanceAcked
                  ? 'The whole instance is acknowledged'
                  : ackedKeys.has(change.key)
                    ? `Stop acknowledging ${change.name}`
                    : `Acknowledge ${change.name}`}
                disabled={savingSuppression || instanceAcked}
                on:click={() => toggleEntityAck(change.key)}
              />
            {/if}
          </div>
          <DriftFieldDiff {change} />
        </div>
      {/each}
    </div>
  </section>
{/if}

{#if detail.unmanaged.length > 0}
  <details class="rounded-lg border border-neutral-200 dark:border-neutral-800">
    <summary class="cursor-pointer px-4 py-2 text-sm text-neutral-500 dark:text-neutral-400">
      Unmanaged on instance ({detail.unmanaged.length}) — info only, not alerting
    </summary>
    <div class="space-y-2 px-4 pt-1 pb-4 opacity-70">
      {#each detail.unmanaged as change (changeId(change))}
        <div class="space-y-2">
          <NarrationBlock line={narrateDriftEntity(change, detail.arrType, level)} {verbose} />
          <DriftFieldDiff {change} />
        </div>
      {/each}
    </div>
  </details>
{/if}
{#if detail.prune.length > 0}
  <section class="space-y-3">
    <h2 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
      Pending removal <span class="text-neutral-500 dark:text-neutral-400">({detail.prune.length})</span>
    </h2>
    <p class="text-xs text-neutral-500 dark:text-neutral-400">
      Praxrr-managed entities that are no longer in your database. A reviewed sync deletes them when pruning is on.
    </p>
    <div class="space-y-2">
      {#each detail.prune as change (changeId(change))}
        <div class="space-y-2">
          <NarrationBlock line={narrateDriftEntity(change, detail.arrType, level)} {verbose} />
          <DriftFieldDiff {change} />
        </div>
      {/each}
    </div>
  </section>
{/if}
