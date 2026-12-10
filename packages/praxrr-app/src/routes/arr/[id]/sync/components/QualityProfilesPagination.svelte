<script lang="ts">
  export let currentPage: number;
  export let totalPages: number;
  export let changePage: (nextPage: number) => void;
</script>

<div class="flex items-center justify-end gap-2">
  <button
    type="button"
    class="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs text-neutral-700 transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
    disabled={currentPage <= 1}
    on:click={() => changePage(currentPage - 1)}
  >
    Previous
  </button>
  <span class="text-xs text-neutral-500 dark:text-neutral-400">
    Page {currentPage} of {totalPages}
  </span>
  <button
    type="button"
    class="rounded-lg border border-neutral-300 px-3 py-1.5 text-xs text-neutral-700 transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800"
    disabled={currentPage >= totalPages}
    on:click={() => changePage(currentPage + 1)}
  >
    Next
  </button>
</div>
