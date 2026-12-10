<script lang="ts">
  import { Check, X } from 'lucide-svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import type { Condition, Test } from '../testingPageHelpers.ts';

  export let row: Test;
  export let conditionTypeLabels: Record<string, string>;
  export let groupedConditions: Record<string, Condition[]>;
  export let conditionTypes: string[];
</script>

<div class="overflow-x-auto rounded-lg border border-neutral-200 dark:border-neutral-800">
  <table class="w-full text-sm">
    <thead class="border-b border-neutral-200 bg-neutral-50 dark:border-neutral-800 dark:bg-neutral-800">
      <tr>
        <th
          class="px-3 py-2 text-left text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Type
        </th>
        <th
          class="px-3 py-2 text-left text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Condition
        </th>
        <th
          class="px-3 py-2 text-left text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Expected
        </th>
        <th
          class="px-3 py-2 text-left text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Actual
        </th>
        <th
          class="px-3 py-2 text-center text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Pass
        </th>
        <th
          class="px-3 py-2 text-center text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Type Pass
        </th>
        <th
          class="px-3 py-2 text-center text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Expected
        </th>
        <th
          class="px-3 py-2 text-center text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Actual
        </th>
        <th
          class="px-3 py-2 text-center text-xs font-medium tracking-wider text-neutral-700 uppercase dark:text-neutral-300"
        >
          Result
        </th>
      </tr>
    </thead>
    <tbody class="divide-y divide-neutral-200 bg-white dark:divide-neutral-800 dark:bg-neutral-900">
      {#each conditionTypes as conditionType, typeIndex}
        {@const conditions = groupedConditions[conditionType]}
        {#each conditions as condition, condIndex}
          <tr>
            {#if condIndex === 0}
              <td
                rowspan={conditions.length}
                class="border-r border-neutral-200 px-3 py-2 align-top font-medium text-neutral-900 dark:border-neutral-800 dark:text-neutral-100"
              >
                {conditionTypeLabels[conditionType] || conditionType}
              </td>
            {/if}
            <td class="px-3 py-2 text-neutral-700 dark:text-neutral-300">
              <div class="flex items-center gap-2">
                <span>{condition.conditionName}</span>
                {#if condition.required}
                  <Badge variant={condition.negate ? 'danger' : 'success'}>Required</Badge>
                {/if}
              </div>
            </td>
            <td
              class="max-w-48 truncate px-3 py-2 font-mono text-xs text-neutral-600 dark:text-neutral-400"
              title={condition.expected}
            >
              {condition.expected}
            </td>
            <td
              class="max-w-48 truncate px-3 py-2 font-mono text-xs text-neutral-600 dark:text-neutral-400"
              title={condition.actual}
            >
              {condition.actual}
            </td>
            <td class="px-3 py-2 text-center">
              {#if condition.passes}
                <div
                  class="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900"
                >
                  <Check size={12} class="text-emerald-600 dark:text-emerald-400" />
                </div>
              {:else}
                <div class="inline-flex h-5 w-5 items-center justify-center rounded-full bg-red-100 dark:bg-red-900">
                  <X size={12} class="text-red-600 dark:text-red-400" />
                </div>
              {/if}
            </td>
            {#if condIndex === 0}
              {@const requiredPass = conditions.filter((c: Condition) => c.required).every((c: Condition) => c.passes)}
              {@const optionalConditions = conditions.filter((c: Condition) => !c.required)}
              {@const optionalPass =
                optionalConditions.length === 0 || optionalConditions.some((c: Condition) => c.passes)}
              {@const typePass = requiredPass && optionalPass}
              <td
                rowspan={conditions.length}
                class="border-l border-neutral-200 px-3 py-2 text-center align-middle dark:border-neutral-800"
              >
                {#if typePass}
                  <div
                    class="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900"
                  >
                    <Check size={14} class="text-emerald-600 dark:text-emerald-400" />
                  </div>
                {:else}
                  <div class="inline-flex h-6 w-6 items-center justify-center rounded-full bg-red-100 dark:bg-red-900">
                    <X size={14} class="text-red-600 dark:text-red-400" />
                  </div>
                {/if}
              </td>
            {/if}
            {#if typeIndex === 0 && condIndex === 0}
              <td
                rowspan={row.conditions.length}
                class="border-l border-neutral-200 px-3 py-2 text-center align-middle dark:border-neutral-800"
              >
                {#if row.should_match}
                  <div
                    class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900"
                  >
                    <Check size={24} class="text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div class="mt-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">MATCH</div>
                {:else}
                  <div
                    class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-red-100 dark:bg-red-900"
                  >
                    <X size={24} class="text-red-600 dark:text-red-400" />
                  </div>
                  <div class="mt-1 text-[10px] font-medium text-red-600 dark:text-red-400">NO MATCH</div>
                {/if}
              </td>
              <td
                rowspan={row.conditions.length}
                class="border-l border-neutral-200 px-3 py-2 text-center align-middle dark:border-neutral-800"
              >
                {#if row.actual_match}
                  <div
                    class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900"
                  >
                    <Check size={24} class="text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div class="mt-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">MATCH</div>
                {:else}
                  <div
                    class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-red-100 dark:bg-red-900"
                  >
                    <X size={24} class="text-red-600 dark:text-red-400" />
                  </div>
                  <div class="mt-1 text-[10px] font-medium text-red-600 dark:text-red-400">NO MATCH</div>
                {/if}
              </td>
              <td
                rowspan={row.conditions.length}
                class="border-l border-neutral-200 px-3 py-2 text-center align-middle dark:border-neutral-800"
              >
                {#if row.result === 'pass'}
                  <div
                    class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900"
                  >
                    <Check size={24} class="text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <div class="mt-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">PASS</div>
                {:else if row.result === 'fail'}
                  <div
                    class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-red-100 dark:bg-red-900"
                  >
                    <X size={24} class="text-red-600 dark:text-red-400" />
                  </div>
                  <div class="mt-1 text-[10px] font-medium text-red-600 dark:text-red-400">FAIL</div>
                {:else}
                  <div
                    class="inline-flex h-10 w-10 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900"
                  >
                    <span class="text-lg font-medium text-amber-600 dark:text-amber-400">?</span>
                  </div>
                  <div class="mt-1 text-[10px] font-medium text-amber-600 dark:text-amber-400">UNKNOWN</div>
                {/if}
              </td>
            {/if}
          </tr>
        {/each}
      {/each}
    </tbody>
  </table>
</div>
