<script lang="ts">
  import { Check, RefreshCw, RotateCw } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';
  import IconCheckbox from '#ui/form/IconCheckbox.svelte';

  export let settingsPending: boolean;
  export let loading: boolean;
  export let reloadPending: boolean;
  export let pendingIdentities: Set<string>;
  export let onDisable: () => Promise<void>;
  export let onRefresh: () => Promise<void>;
  export let onReload: () => Promise<void>;
</script>

<div class="flex shrink-0 flex-col items-stretch gap-3 sm:items-end">
  <div class="flex items-center gap-3 rounded-lg border border-neutral-200 px-3 py-2 dark:border-neutral-700">
    <IconCheckbox
      label="Enable plugins"
      icon={Check}
      checked={true}
      disabled={settingsPending || loading || reloadPending || pendingIdentities.size > 0}
      title="Disable plugins"
      on:click={() => onDisable()}
    />
    <div class="min-w-0">
      <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">Plugins enabled</p>
      <p class="text-xs text-neutral-500 dark:text-neutral-400">Turn off to pause scan and management</p>
    </div>
  </div>
  <div class="flex shrink-0 flex-wrap gap-2">
    <Button
      text="Refresh registry"
      variant="secondary"
      size="sm"
      icon={RefreshCw}
      disabled={loading || reloadPending || settingsPending || pendingIdentities.size > 0}
      aria-busy={loading}
      onclick={onRefresh}
    />
    <Button
      text="Reload plugins"
      variant="primary"
      size="sm"
      icon={RotateCw}
      disabled={loading || reloadPending || settingsPending || pendingIdentities.size > 0}
      aria-busy={reloadPending}
      onclick={onReload}
    />
  </div>
</div>
