<script lang="ts">
  // Loading skeleton for the outgoing changes table.
</script>

<div class="overflow-hidden rounded-lg border border-neutral-200 dark:border-neutral-800">
  <table class="w-full">
    <thead class="border-b border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-800">
      <tr>
        <th class="w-12 px-4 py-3"></th>
        <th
          class="px-4 py-3 text-left text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Operation
        </th>
        <th
          class="px-4 py-3 text-left text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Entity
        </th>
        <th
          class="px-4 py-3 text-left text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Name
        </th>
        <th
          class="px-4 py-3 text-left text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          File
        </th>
      </tr>
    </thead>
    <tbody class="divide-y divide-neutral-200 bg-white dark:divide-neutral-800 dark:bg-neutral-900">
      {#each Array(5) as _}
        <tr class="animate-pulse">
          <td class="px-4 py-3 text-center">
            <div
              class="mx-auto h-5 w-5 rounded border-2 border-neutral-300 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800"
            ></div>
          </td>
          <td class="px-4 py-3"><div class="h-5 w-16 rounded bg-neutral-200 dark:bg-neutral-700"></div></td>
          <td class="px-4 py-3"><div class="h-4 w-20 rounded bg-neutral-200 dark:bg-neutral-700"></div></td>
          <td class="px-4 py-3"><div class="h-4 w-32 rounded bg-neutral-200 dark:bg-neutral-700"></div></td>
          <td class="px-4 py-3"><div class="h-4 w-28 rounded bg-neutral-200 dark:bg-neutral-700"></div></td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>
