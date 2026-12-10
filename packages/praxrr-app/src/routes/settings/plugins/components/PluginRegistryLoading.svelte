<script lang="ts">
  import { RefreshCw } from 'lucide-svelte';
</script>

<section
  class="rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-8 text-center dark:border-neutral-700 dark:bg-neutral-900"
  aria-busy="true"
>
  <RefreshCw class="mx-auto animate-spin text-neutral-400" size={24} aria-hidden="true" />
  <h2 class="mt-3 font-semibold text-neutral-900 dark:text-neutral-100">Loading plugin registry</h2>
  <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">Reading the redacted management inventory.</p>
</section>
