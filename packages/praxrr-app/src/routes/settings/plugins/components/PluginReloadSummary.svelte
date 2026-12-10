<script lang="ts">
  import type { ReloadSummary } from '../pluginPageHelpers.ts';

  export let reloadSummary: ReloadSummary;
</script>

<section
  class="rounded-xl border p-4 {reloadSummary.rejected > 0
    ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100'
    : 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100'}"
  aria-labelledby="plugin-reload-summary"
>
  <h2 id="plugin-reload-summary" class="font-semibold">Latest reload summary</h2>
  <dl class="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
    <div>
      <dt class="opacity-70">Discovered</dt>
      <dd class="text-lg font-semibold">{reloadSummary.discovered}</dd>
    </div>
    <div>
      <dt class="opacity-70">Registered</dt>
      <dd class="text-lg font-semibold">{reloadSummary.registered}</dd>
    </div>
    <div>
      <dt class="opacity-70">Rejected</dt>
      <dd class="text-lg font-semibold">{reloadSummary.rejected}</dd>
    </div>
    <div>
      <dt class="opacity-70">Missing</dt>
      <dd class="text-lg font-semibold">{reloadSummary.missing}</dd>
    </div>
  </dl>
  {#if reloadSummary.rejected > 0}
    <p class="mt-3 text-sm">
      Rejected entries are reported only as an aggregate. Review server logs for redacted validation diagnostics.
    </p>
  {/if}
</section>
