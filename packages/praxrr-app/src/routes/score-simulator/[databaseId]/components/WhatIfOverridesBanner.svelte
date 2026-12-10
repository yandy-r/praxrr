<script lang="ts">
  import { RotateCcw } from 'lucide-svelte';
  import Button from '#ui/button/Button.svelte';

  export let overrideCount: number;
  export let onResetAll: () => void;
</script>

<div
  class="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200"
>
  <span>{overrideCount} What-if change{overrideCount > 1 ? 's' : ''} active.</span>
  <span class="text-neutral-500">Overrides are temporary and will not be saved.</span>
  <Button text="Reset All" variant="ghost" size="xs" icon={RotateCcw} on:click={onResetAll} />
</div>
