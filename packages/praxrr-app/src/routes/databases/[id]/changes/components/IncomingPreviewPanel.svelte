<script lang="ts">
  // Incoming pull preview (snapshot diff and predicted conflicts) for the database changes page.
  import Badge from '#ui/badge/Badge.svelte';
  import { Loader2 } from 'lucide-svelte';
  import type { components } from '#api/v1.d.ts';
  import SnapshotDiff from '#ui/snapshots/SnapshotDiff.svelte';
  import { getConflictOutcome } from './changesHelpers';

  export let previewLoading: boolean;
  export let previewStale: boolean;
  export let incomingPreview: IncomingPreview | null;
  export let onRetry: () => void;

  type IncomingPreview = components['schemas']['IncomingPreview'];
</script>

<div class="mt-4 space-y-4">
  {#if previewLoading}
    <div
      class="flex items-center gap-2 rounded-lg border border-neutral-200 p-4 text-sm text-neutral-600 dark:border-neutral-800 dark:text-neutral-400"
      role="status"
    >
      <Loader2 size={16} class="animate-spin" />
      Building incoming preview…
    </div>
  {:else if previewStale}
    <div
      class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
    >
      <span>The repository changed while the preview was being built. Retry to get a current preview.</span>
      <button
        type="button"
        on:click={onRetry}
        class="rounded-md border border-amber-400 px-3 py-1 text-sm font-medium transition-colors hover:bg-amber-100 dark:border-amber-600 dark:hover:bg-amber-900/40"
      >
        Retry preview
      </button>
    </div>
  {:else if incomingPreview}
    <div class="space-y-4">
      <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Incoming preview</h3>

      {#if !incomingPreview.available}
        <div
          class="rounded-lg border border-dashed border-neutral-300 p-4 text-sm text-neutral-500 dark:border-neutral-700 dark:text-neutral-400"
        >
          Preview is not available for this database{incomingPreview.unavailableReason === 'local_source'
            ? ' because it uses a local source with no upstream to compare against'
            : ''}.
        </div>
      {:else}
        {#if incomingPreview.commitsAhead > 0}
          <div
            class="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
            role="alert"
          >
            The local branch has diverged from upstream ({incomingPreview.commitsAhead} local commit{incomingPreview.commitsAhead ===
            1
              ? ''
              : 's'} ahead). The pull itself may not fast-forward.
          </div>
        {/if}

        <SnapshotDiff
          sections={incomingPreview.sections}
          summary={incomingPreview.summary}
          desiredLabel="After pull"
          emptyMessage="Pulling would make no entity changes."
        />

        <div class="space-y-2">
          <h4 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Predicted conflicts</h4>
          {#if incomingPreview.predictedConflicts.length === 0}
            <p class="text-sm text-neutral-500 dark:text-neutral-400">No conflicts predicted for your local changes.</p>
          {:else}
            <div class="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
              <table class="w-full text-sm">
                <caption class="sr-only">Predicted conflicts between local changes and incoming commits</caption>
                <thead class="bg-neutral-50 dark:bg-neutral-900">
                  <tr
                    class="text-left text-xs font-medium tracking-wide text-neutral-500 uppercase dark:text-neutral-400"
                  >
                    <th scope="col" class="px-4 py-2">Entity</th>
                    <th scope="col" class="px-4 py-2">Op</th>
                    <th scope="col" class="px-4 py-2">Operation</th>
                    <th scope="col" class="px-4 py-2">Reason</th>
                    <th scope="col" class="px-4 py-2">Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {#each incomingPreview.predictedConflicts as conflict (conflict.opId)}
                    {@const outcome = getConflictOutcome(conflict)}
                    <tr class="border-t border-neutral-200 align-top dark:border-neutral-800">
                      <td class="px-4 py-2">
                        <span class="text-neutral-900 dark:text-neutral-100">
                          {conflict.entityName ?? 'Unknown'}
                        </span>
                        {#if conflict.entityType}
                          <span class="ml-1 font-mono text-xs text-neutral-400 dark:text-neutral-500">
                            {conflict.entityType}
                          </span>
                        {/if}
                      </td>
                      <td class="px-4 py-2 font-mono text-xs text-neutral-500 dark:text-neutral-400">
                        #{conflict.opId}
                      </td>
                      <td class="px-4 py-2 text-neutral-700 dark:text-neutral-300">
                        {conflict.operation ?? '—'}
                      </td>
                      <td class="px-4 py-2 font-mono text-xs text-neutral-500 dark:text-neutral-400">
                        {conflict.conflictReason}
                      </td>
                      <td class="px-4 py-2">
                        <Badge variant={outcome.variant} size="md">{outcome.label}</Badge>
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}

          {#each incomingPreview.predictedErrors as predictedError (predictedError.opId)}
            <div
              class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
              role="alert"
            >
              <span class="font-mono text-xs">Op #{predictedError.opId}</span>
              could not be evaluated: {predictedError.error}
            </div>
          {/each}
        </div>
      {/if}
    </div>
  {/if}
</div>
