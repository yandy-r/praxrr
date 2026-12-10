<script lang="ts">
  import { update } from '#lib/client/stores/dirty.ts';
  import DropdownSelect from '#ui/dropdown/DropdownSelect.svelte';
  import {
    autoPullOptions,
    conflictStrategyOptions,
    localOpsOptions,
    syncStrategyOptions,
  } from './instanceFormOptions.ts';

  export let showGitIdentity: boolean;
  export let localOpsEnabled: string;
  export let conflictStrategy: string;
  export let syncStrategy: string;
  export let autoPull: string;
</script>

<!-- Local Ops Only Row -->
{#if showGitIdentity}
  <div class="space-y-2">
    <span class="block text-sm font-medium text-neutral-900 dark:text-neutral-100"> Local Ops Only </span>
    <p class="text-xs text-neutral-500 dark:text-neutral-400">
      Force changes to save as local user ops even when a personal access token is set.
    </p>
    <DropdownSelect
      value={localOpsEnabled}
      options={localOpsOptions}
      fullWidth
      on:change={(e) => update('localOpsEnabled', e.detail)}
    />
  </div>
{/if}

<!-- Conflict Strategy Row -->
{#if !showGitIdentity || localOpsEnabled === 'true'}
  <div class="space-y-2">
    <span class="block text-sm font-medium text-neutral-900 dark:text-neutral-100"> Conflict Strategy </span>
    <p class="text-xs text-neutral-500 dark:text-neutral-400">
      How to handle user ops that conflict with upstream changes.
    </p>
    <ul class="list-disc space-y-1 pl-5 text-xs text-neutral-500 dark:text-neutral-400">
      <li>
        <span class="font-medium text-neutral-700 dark:text-neutral-200">Override:</span>
        reapply your local change with updated guards.
      </li>
      <li>
        <span class="font-medium text-neutral-700 dark:text-neutral-200">Align:</span>
        drop the local op and accept upstream changes.
      </li>
      <li>
        <span class="font-medium text-neutral-700 dark:text-neutral-200">Ask:</span>
        mark conflicts as pending for manual review.
      </li>
    </ul>
    <DropdownSelect
      value={conflictStrategy}
      options={conflictStrategyOptions}
      fullWidth
      on:change={(e) => update('conflictStrategy', e.detail)}
    />
  </div>
{/if}

<!-- Sync Strategy Row -->
<div class="space-y-2">
  <span class="block text-sm font-medium text-neutral-900 dark:text-neutral-100"> Sync Strategy </span>
  <p class="text-xs text-neutral-500 dark:text-neutral-400">
    How often to check for updates from the remote repository
  </p>
  <DropdownSelect
    value={syncStrategy}
    options={syncStrategyOptions}
    fullWidth
    on:change={(e) => update('syncStrategy', e.detail)}
  />
</div>

<!-- Auto Pull Row -->
<div class="space-y-2">
  <span class="block text-sm font-medium text-neutral-900 dark:text-neutral-100"> Auto Pull </span>
  <p class="text-xs text-neutral-500 dark:text-neutral-400">
    Automatically pull updates when available, or just receive notifications
  </p>
  <DropdownSelect value={autoPull} options={autoPullOptions} on:change={(e) => update('autoPull', e.detail)} />
</div>
{#if autoPull === 'false'}
  <p class="text-xs text-amber-600 dark:text-amber-400">
    You will receive notifications when updates are available but they won't be applied automatically
  </p>
{/if}
