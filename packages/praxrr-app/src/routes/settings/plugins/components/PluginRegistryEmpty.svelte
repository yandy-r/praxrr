<script lang="ts">
  import { RotateCw } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';

  export let loading: boolean;
  export let reloadPending: boolean;
  export let settingsPending: boolean;
  export let onReload: () => Promise<void>;
</script>

<section
  class="rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-8 text-center dark:border-neutral-700 dark:bg-neutral-900"
  aria-labelledby="plugins-empty-title"
>
  <h2 id="plugins-empty-title" class="font-semibold text-neutral-900 dark:text-neutral-100">No plugins discovered</h2>
  <p class="mx-auto mt-2 max-w-xl text-sm leading-6 text-neutral-600 dark:text-neutral-400">
    The enabled registry contains no validated plugin records. Reload to rescan the configured
    <code class="font-mono">PLUGINS_DIR</code>.
  </p>
  <div class="mt-4">
    <Button
      text="Reload plugins"
      variant="primary"
      size="sm"
      icon={RotateCw}
      disabled={loading || reloadPending || settingsPending}
      aria-busy={reloadPending}
      onclick={onReload}
    />
  </div>
</section>
