<script lang="ts">
  import type { UnifiedSourceOption } from './qualityProfilesSection.ts';

  export let sourceFilter: string;
  export let searchTerm: string;
  export let allSourceOptions: UnifiedSourceOption[];
  export let setSourceFilter: (value: string) => void;
  export let setSearchTerm: (value: string) => void;
  export let clearFilters: () => void;
</script>

<div class="grid gap-3 md:grid-cols-[minmax(220px,280px)_1fr_auto]">
  <label class="space-y-1 text-sm">
    <span class="text-xs font-medium text-neutral-700 dark:text-neutral-300">Source</span>
    <select
      class="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
      value={sourceFilter}
      on:change={(event) => setSourceFilter((event.currentTarget as HTMLSelectElement).value)}
    >
      <option value="all">All sources</option>
      {#each allSourceOptions as source}
        <option value={source.key}>{source.label}</option>
      {/each}
    </select>
  </label>

  <label class="space-y-1 text-sm">
    <span class="text-xs font-medium text-neutral-700 dark:text-neutral-300">Search</span>
    <input
      type="search"
      class="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-800 placeholder:text-neutral-400 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:placeholder:text-neutral-500"
      placeholder="Search profile or source"
      value={searchTerm}
      on:input={(event) => setSearchTerm((event.currentTarget as HTMLInputElement).value)}
    />
  </label>

  <button
    type="button"
    class="self-end rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-700 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
    on:click={clearFilters}
  >
    Clear
  </button>
</div>
