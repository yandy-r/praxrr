<script lang="ts">
  import Button from '#ui/button/Button.svelte';
  import type { LoadErrorKind } from '../pluginPageHelpers.ts';

  export let loading: boolean;
  export let loadError: string | null;
  export let loadErrorKind: LoadErrorKind | null;
  export let onRetry: () => Promise<void>;
</script>

<section
  class="rounded-xl border border-red-300 bg-red-50 p-5 text-red-950 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-100"
  aria-labelledby="plugin-load-error"
>
  <h2 id="plugin-load-error" class="font-semibold">
    {loadErrorKind === 'unauthorized' ? 'Authentication required' : 'Plugin registry unavailable'}
  </h2>
  <p class="mt-2 text-sm break-words">{loadError}</p>
  <div class="mt-4">
    <Button text="Retry load" variant="secondary" size="sm" disabled={loading} onclick={onRetry} />
  </div>
</section>
