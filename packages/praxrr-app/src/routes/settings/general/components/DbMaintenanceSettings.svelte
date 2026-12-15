<script lang="ts">
  import { onDestroy } from 'svelte';
  import { enhance } from '$app/forms';
  import { alertStore } from '#alerts/store.ts';
  import { Save, Check } from 'lucide-svelte';
  import NumberInput from '#ui/form/NumberInput.svelte';
  import IconCheckbox from '#ui/form/IconCheckbox.svelte';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import { clear, initEdit, isDirty, resetFromServer, update as updateField } from '#stores/dirty.ts';
  import {
    DB_MAINTENANCE_RETENTION_DAYS,
    type DbMaintenanceRunResult,
    type DbStorageStats,
    type DbVacuumOutcome,
  } from '#shared/maintenance/types.ts';

  export let settings: {
    enabled: boolean;
    retentionDays: number;
    vacuumEnabled: boolean;
    lastRun: DbMaintenanceRunResult | null;
  };
  export let storage: DbStorageStats;

  // Local copies, so saving another card on this page (which reloads `settings`) keeps unsaved edits.
  let { enabled, retentionDays, vacuumEnabled } = settings;

  initEdit({ enabled, retentionDays, vacuumEnabled });
  onDestroy(clear);

  function trackForm(fields: { enabled: boolean; retentionDays: number; vacuumEnabled: boolean }) {
    updateField('enabled', fields.enabled);
    updateField('retentionDays', fields.retentionDays);
    updateField('vacuumEnabled', fields.vacuumEnabled);
  }
  $: trackForm({ enabled, retentionDays, vacuumEnabled });

  const VACUUM_LABELS: Record<DbVacuumOutcome, string> = {
    disabled: 'Off',
    not_needed: 'Not needed',
    completed: 'Completed',
  };

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  $: storageRows = [
    { label: 'Database file', value: formatBytes(storage.databaseBytes) },
    { label: 'Free space in file', value: formatBytes(storage.freeBytes) },
    { label: 'Write-ahead log', value: formatBytes(storage.walBytes) },
    ...storage.tables.map((table) => ({ label: `${table.name} rows`, value: table.rows.toLocaleString() })),
  ];

  $: lastRunRows = settings.lastRun
    ? [
        { label: 'Finished', value: new Date(settings.lastRun.finishedAt).toLocaleString() },
        { label: 'Result', value: settings.lastRun.status === 'success' ? 'Success' : 'Failed' },
        { label: 'Duration', value: `${(settings.lastRun.durationMs / 1000).toFixed(1)} s` },
        { label: 'History rows deleted', value: settings.lastRun.historyRowsDeleted.toLocaleString() },
        { label: 'Inactive ops deleted', value: settings.lastRun.opsDeleted.toLocaleString() },
        { label: 'VACUUM', value: settings.lastRun.vacuum ? VACUUM_LABELS[settings.lastRun.vacuum] : 'Not reached' },
        {
          label: 'Size before and after',
          value: `${formatBytes(settings.lastRun.sizeBytesBefore)} → ${formatBytes(settings.lastRun.sizeBytesAfter)}`,
        },
      ]
    : [];
</script>

<form
  method="POST"
  action="?/updateDbMaintenance"
  use:enhance={() => {
    const submitted = { enabled, retentionDays, vacuumEnabled };
    return async ({ result, update }) => {
      if (result.type === 'failure' && result.data) {
        alertStore.add('error', (result.data as { error?: string }).error || 'Failed to save');
      } else if (result.type === 'success') {
        alertStore.add('success', 'Database maintenance settings saved successfully!');
        // The saved values are the new baseline; anything edited since the submit stays dirty.
        resetFromServer(submitted);
        trackForm({ enabled, retentionDays, vacuumEnabled });
      }
      await update({ reset: false });
    };
  }}
>
  <div class="space-y-6">
    <div class="space-y-2">
      <div class="flex items-center gap-3">
        <IconCheckbox
          label="Enable Nightly Maintenance"
          icon={Check}
          checked={enabled}
          on:click={() => (enabled = !enabled)}
        />
        <input type="hidden" name="enabled" value={enabled ? 'on' : ''} />
        <button type="button" class="flex-1 text-left" on:click={() => (enabled = !enabled)}>
          <span class="text-sm font-medium text-neutral-900 dark:text-neutral-50">Enable Nightly Maintenance</span>
          <p class="text-xs text-neutral-500 dark:text-neutral-400">
            Runs at 03:00 server time. Prunes old operation history and inactive operations.
          </p>
        </button>
      </div>

      <div class="flex items-center gap-3">
        <IconCheckbox
          label="Reclaim Disk Space"
          icon={Check}
          checked={vacuumEnabled}
          on:click={() => (vacuumEnabled = !vacuumEnabled)}
        />
        <input type="hidden" name="vacuum_enabled" value={vacuumEnabled ? 'on' : ''} />
        <button type="button" class="flex-1 text-left" on:click={() => (vacuumEnabled = !vacuumEnabled)}>
          <span class="text-sm font-medium text-neutral-900 dark:text-neutral-50">Reclaim Disk Space (VACUUM)</span>
          <p class="text-xs text-neutral-500 dark:text-neutral-400">
            Rewrites the database file when at least 10% of it is free. Praxrr does not respond while this runs, and it
            needs free disk space of up to twice the database size.
          </p>
        </button>
      </div>
    </div>

    <label class="block">
      <span class="text-sm font-medium text-neutral-900 dark:text-neutral-50">Retention Period (days)</span>
      <NumberInput
        name="retention_days"
        id="db_maintenance_retention_days"
        bind:value={retentionDays}
        min={DB_MAINTENANCE_RETENTION_DAYS.min}
        max={DB_MAINTENANCE_RETENTION_DAYS.max}
      />
      <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
        Conflicts, errors, each operation's latest result, and anything a snapshot or undo needs are kept longer.
      </p>
    </label>

    <div class="grid gap-6 md:grid-cols-2">
      <div>
        <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-50">Current Size</h3>
        <dl class="mt-2 space-y-1 text-sm">
          {#each storageRows as row (row.label)}
            <div class="flex justify-between gap-4">
              <dt class="text-neutral-500 dark:text-neutral-400">{row.label}</dt>
              <dd class="font-mono text-neutral-900 dark:text-neutral-50">{row.value}</dd>
            </div>
          {/each}
        </dl>
      </div>

      <div>
        <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-50">Last Run</h3>
        {#if settings.lastRun}
          <dl class="mt-2 space-y-1 text-sm">
            {#each lastRunRows as row (row.label)}
              <div class="flex justify-between gap-4">
                <dt class="text-neutral-500 dark:text-neutral-400">{row.label}</dt>
                <dd class="font-mono text-neutral-900 dark:text-neutral-50">{row.value}</dd>
              </div>
            {/each}
          </dl>
        {:else}
          <p class="mt-2 text-sm text-neutral-500 dark:text-neutral-400">Maintenance has not run yet.</p>
        {/if}
      </div>
    </div>

    <div class="flex justify-end gap-3 border-t border-neutral-200 pt-6 dark:border-neutral-800">
      <button
        type="submit"
        disabled={!$isDirty}
        class="bg-accent-600 hover:bg-accent-700 dark:bg-accent-500 dark:hover:bg-accent-600 flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Save size={16} />
        Save Changes
      </button>
    </div>
  </div>
</form>

<DirtyModal />
