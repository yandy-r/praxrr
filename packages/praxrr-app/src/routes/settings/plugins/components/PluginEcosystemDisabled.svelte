<script lang="ts">
  import { Check } from 'lucide-svelte';
  import IconCheckbox from '#ui/form/IconCheckbox.svelte';

  export let settingsPending: boolean;
  export let loading: boolean;
  export let onEnable: () => Promise<void>;
</script>

<section
  class="rounded-xl border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900"
  aria-labelledby="plugin-disabled-title"
>
  <h2 id="plugin-disabled-title" class="text-lg font-semibold text-neutral-900 dark:text-neutral-50">
    Plugin ecosystem is off
  </h2>
  <p class="mt-2 max-w-3xl text-sm leading-6 text-neutral-600 dark:text-neutral-400">
    Enable plugins to scan
    <code class="font-mono">PLUGINS_DIR</code>, register validated manifests, and manage each plugin's saved enablement
    intent. Observe dispatch stays inactive until the ecosystem is on. Per-plugin toggles are separate from this master
    switch.
  </p>
  <div class="mt-5 flex items-start gap-3">
    <IconCheckbox
      label="Enable plugins"
      icon={Check}
      checked={false}
      disabled={settingsPending || loading}
      title="Enable plugins"
      on:click={() => onEnable()}
    />
    <div class="min-w-0 flex-1">
      <p class="text-sm font-medium text-neutral-900 dark:text-neutral-50">Enable plugins</p>
      <p class="mt-1 text-xs leading-5 text-neutral-500 dark:text-neutral-400">
        Turns on discovery and management without editing environment variables or restarting Praxrr.
      </p>
    </div>
  </div>
</section>
