<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { Loader2, Save } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';
  import DropdownSelect from '#ui/dropdown/DropdownSelect.svelte';
  import { DRIFT_REMEDIATION_MODE_DESCRIPTION } from '#ui/drift/driftStatus.ts';
  import { isDirty, update } from '#stores/dirty.ts';
  import { resolveSyncSectionLabel } from '#shared/narration/templates.ts';
  import type { DriftDetailResponse } from '#sync/drift/responses.ts';
  import type { DriftRemediationMode } from '#sync/drift/types.ts';
  import type { SyncPreviewSection } from '#sync/preview/types.ts';
  import { MODE_OPTIONS, POLICY_SECTIONS } from '../driftDetailPage.ts';

  export let detail: DriftDetailResponse;
  export let policyMode: DriftRemediationMode;
  export let policySections: SyncPreviewSection[];
  export let availablePolicySections: SyncPreviewSection[];
  export let savingPolicy: boolean;
  export let policyInvalid: boolean;

  const dispatch = createEventDispatcher<{ save: void }>();

  function setPolicyMode(event: CustomEvent<string>) {
    update('mode', event.detail as DriftRemediationMode);
  }

  function togglePolicySection(section: SyncPreviewSection, checked: boolean) {
    const selected = new Set(policySections);
    if (checked) selected.add(section);
    else selected.delete(section);
    // Keep canonical order so the dirty snapshot compare is order-stable.
    update(
      'allowedSections',
      POLICY_SECTIONS.map((entry) => entry.section).filter((value) => selected.has(value))
    );
  }

  function requestSavePolicy() {
    dispatch('save');
  }
</script>

<section
  class="space-y-4 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800"
  aria-labelledby="drift-policy-heading"
>
  <div class="space-y-1">
    <h2 id="drift-policy-heading" class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
      Remediation policy
    </h2>
    <p class="text-xs text-neutral-500 dark:text-neutral-400">
      How Praxrr responds when this instance drifts. {DRIFT_REMEDIATION_MODE_DESCRIPTION[policyMode]}
    </p>
  </div>

  <div class="flex flex-wrap items-start gap-6">
    <DropdownSelect
      label="Mode"
      value={policyMode}
      options={MODE_OPTIONS}
      disabled={savingPolicy}
      on:change={setPolicyMode}
    />

    <fieldset class="space-y-2" disabled={savingPolicy}>
      <legend class="text-sm text-neutral-500 dark:text-neutral-400">Allowed sections</legend>
      <div class="flex flex-wrap gap-4">
        {#each availablePolicySections as section (section)}
          <label class="flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-300">
            <input
              type="checkbox"
              class="h-4 w-4 rounded border-neutral-300 dark:border-neutral-700"
              checked={policySections.includes(section)}
              on:change={(event) => togglePolicySection(section, event.currentTarget.checked)}
            />
            {resolveSyncSectionLabel(section)}
          </label>
        {/each}
      </div>
      <p class="text-xs text-neutral-500 dark:text-neutral-400">
        {#if policyMode === 'notify'}
          Limits which sections a notification suggests reconciling. Leave empty to suggest all.
        {:else if policyMode === 'auto'}
          Only these sections are ever reconciled automatically.
        {:else}
          Used by Notify and Auto modes.
        {/if}
      </p>
    </fieldset>
  </div>

  {#if policyMode === 'auto'}
    <div
      class="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-900/20 dark:text-amber-200"
      role="note"
    >
      Auto mode writes to this {detail.arrType} instance without a human reviewing each change. Praxrr still creates and verifies
      a reviewed preview first, and it never deletes, skips acknowledged or snoozed drift, holds when Canary gating applies,
      and tries once per distinct drift.
    </div>
  {/if}
  {#if policyInvalid}
    <p class="text-xs text-red-700 dark:text-red-300">Select at least one section to enable auto mode.</p>
  {/if}

  <div class="flex items-center justify-end gap-3">
    {#if $isDirty}
      <span class="text-xs text-neutral-500 dark:text-neutral-400">Unsaved changes</span>
    {/if}
    <Button
      text={savingPolicy ? 'Saving…' : 'Save policy'}
      variant="primary"
      icon={savingPolicy ? Loader2 : Save}
      iconColor={savingPolicy ? 'text-white animate-spin' : 'text-white'}
      disabled={savingPolicy || !$isDirty || policyInvalid}
      on:click={requestSavePolicy}
    />
  </div>
</section>
