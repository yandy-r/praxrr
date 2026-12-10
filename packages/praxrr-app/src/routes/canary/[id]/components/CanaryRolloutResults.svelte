<script lang="ts">
  import Badge from '#ui/badge/Badge.svelte';
  import type { CanaryRolloutDetail } from '#sync/canary/types.ts';

  export let rollout: CanaryRolloutDetail;
</script>

{#if rollout.rolloutResults.length > 0}
  <section class="space-y-3">
    <h2 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
      Rollout results <span class="text-neutral-500 dark:text-neutral-400">({rollout.rolloutResults.length})</span>
    </h2>
    <ul class="space-y-2">
      {#each rollout.rolloutResults as result (result.instanceId)}
        <li
          class="flex flex-wrap items-center gap-3 rounded-lg border border-neutral-200 px-4 py-2 text-sm dark:border-neutral-800"
        >
          <span class="font-medium text-neutral-900 dark:text-neutral-100">{result.instanceName}</span>
          <Badge variant={result.status === 'success' ? 'success' : result.status === 'skipped' ? 'neutral' : 'danger'}>
            {result.status}
          </Badge>
          {#if result.error}
            <span class="text-xs text-red-700 dark:text-red-300">{result.error}</span>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}
