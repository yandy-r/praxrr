<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { X } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';
  import SyncPreviewPanel from '../../../arr/[id]/sync/components/SyncPreviewPanel.svelte';
  import { resolveSyncSectionLabel } from '#shared/narration/templates.ts';
  import type { DriftDetailResponse } from '#sync/drift/responses.ts';
  import type { SyncPreviewRouteState } from '../driftDetailPage.ts';

  export let detail: DriftDetailResponse;
  export let canReconcile: boolean;
  export let previewState: SyncPreviewRouteState;
  export let reconciling: boolean;
  export let reconcileIncludesAcked: boolean;

  const dispatch = createEventDispatcher<{ dismiss: void }>();
</script>

{#if canReconcile && previewState.status === 'idle'}
  <p class="text-xs text-neutral-500 dark:text-neutral-400">
    Reconcile builds a reviewed sync preview limited to the drifted sections:
    {detail.reconcilableSections.map(resolveSyncSectionLabel).join(', ')}. Nothing is written until you apply it.
    {#if reconcileIncludesAcked}
      Acknowledged changes in these sections are reverted too.
    {/if}
  </p>
{/if}

{#if previewState.status !== 'idle'}
  <section class="space-y-2" aria-label="Reconcile preview">
    <div class="flex justify-end">
      <Button
        text="Dismiss preview"
        size="xs"
        variant="ghost"
        icon={X}
        disabled={reconciling}
        on:click={() => dispatch('dismiss')}
      />
    </div>
    <SyncPreviewPanel
      {previewState}
      instanceName={detail.instanceName}
      regenerateEndpoint={`/api/v1/drift/${detail.instanceId}/reconcile`}
      on:applied
    />
  </section>
{/if}
