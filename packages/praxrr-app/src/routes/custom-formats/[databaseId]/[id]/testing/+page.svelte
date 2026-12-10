<script lang="ts">
  import { goto, invalidateAll } from '$app/navigation';
  import { page } from '#stores/page.ts';
  import { enhance } from '$app/forms';
  import { Plus, AlertTriangle, Check, X, Pencil, Trash2 } from 'lucide-svelte';
  import ExpandableTable from '#ui/table/ExpandableTable.svelte';
  import Modal from '#ui/modal/Modal.svelte';
  import StickyCard from '#ui/card/StickyCard.svelte';
  import Button from '#ui/button/Button.svelte';
  import TableActionButton from '#ui/table/TableActionButton.svelte';
  import type { PageData } from './$types';
  import TestConditionsTable from './components/TestConditionsTable.svelte';
  import TestParsedValues from './components/TestParsedValues.svelte';
  import { columns, getRowId, groupConditionsByType, type Condition, type Test } from './testingPageHelpers.ts';
  import { clear } from '#lib/client/stores/dirty.ts';
  import { alertStore } from '#lib/client/alerts/store.ts';

  export let data: PageData;
  let readOnly = false;

  const readOnlyMessage = 'Entity tests are read-only for this database.';

  function notifyReadOnly() {
    alertStore.add('info', readOnlyMessage);
  }

  // Clear dirty state - this is a read-only listing page
  clear();

  $: readOnly = !data.canWriteToBase;

  function handleAddTest() {
    if (readOnly) {
      notifyReadOnly();
      return;
    }
    goto(`/custom-formats/${$page.params.databaseId}/${$page.params.id}/testing/new`);
  }

  // Delete modal state
  let showDeleteModal = false;
  let testToDelete: Test | null = null;
  let deleteForm: HTMLFormElement | null = null;

  function handleDeleteClick(test: Test, form: HTMLFormElement) {
    testToDelete = test;
    deleteForm = form;
    showDeleteModal = true;
  }

  function handleDeleteConfirm() {
    if (deleteForm) {
      deleteForm.requestSubmit();
    }
    showDeleteModal = false;
    testToDelete = null;
    deleteForm = null;
  }

  function handleDeleteCancel() {
    showDeleteModal = false;
    testToDelete = null;
    deleteForm = null;
  }
</script>

<svelte:head>
  <title>{data.format.name} - Testing - {data.currentDatabase.name} - Praxrr</title>
</svelte:head>

<div class="space-y-6">
  <StickyCard position="top">
    <svelte:fragment slot="left">
      <div>
        <h2 class="text-lg font-semibold text-neutral-900 dark:text-neutral-100">Test Cases</h2>
        <p class="text-sm text-neutral-600 dark:text-neutral-400">Test release titles against this custom format</p>
      </div>
    </svelte:fragment>
    <svelte:fragment slot="right">
      <Button
        text="Add Test"
        icon={Plus}
        iconColor="text-blue-600 dark:text-blue-400"
        variant="secondary"
        on:click={handleAddTest}
      />
    </svelte:fragment>
  </StickyCard>

  <div class="mt-6 space-y-6 pb-12 md:px-4">
    <!-- Parser Warning -->
    {#if !data.parserAvailable}
      <div
        class="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-900/20"
      >
        <AlertTriangle size={20} class="text-amber-600 dark:text-amber-400" />
        <div>
          <p class="text-sm font-medium text-amber-800 dark:text-amber-200">Parser service unavailable</p>
          <p class="text-xs text-amber-600 dark:text-amber-400">
            Test results cannot be evaluated. Start the parser microservice to see pass/fail status.
          </p>
        </div>
      </div>
    {/if}

    <!-- Tests List -->
    {#if data.tests.length === 0}
      <div
        class="rounded-lg border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-900"
      >
        <p class="text-neutral-600 dark:text-neutral-400">
          No test cases yet. Add a test to verify this custom format works correctly.
        </p>
      </div>
    {:else}
      <ExpandableTable
        {columns}
        data={data.tests}
        {getRowId}
        emptyMessage="No test cases found"
        flushExpanded={true}
        responsive={true}
      >
        <svelte:fragment slot="cell" let:row let:column>
          {#if column.key === 'title'}
            <code class="font-mono text-sm">{row.title}</code>
            {#if row.description}
              <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{row.description}</p>
            {/if}
          {:else if column.key === 'should_match'}
            {#if row.should_match}
              <span
                class="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
              >
                Should Match
              </span>
            {:else}
              <span
                class="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-900 dark:text-red-200"
              >
                Shouldn't Match
              </span>
            {/if}
          {:else if column.key === 'type'}
            <span
              class="inline-flex items-center gap-1 rounded bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
            >
              {row.type}
            </span>
          {:else if column.key === 'result'}
            {#if row.result === 'pass'}
              <div class="flex items-center justify-center">
                <div class="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900">
                  <Check size={14} class="text-emerald-600 dark:text-emerald-400" />
                </div>
              </div>
            {:else if row.result === 'fail'}
              <div class="flex items-center justify-center">
                <div class="flex h-6 w-6 items-center justify-center rounded-full bg-red-100 dark:bg-red-900">
                  <X size={14} class="text-red-600 dark:text-red-400" />
                </div>
              </div>
            {:else}
              <div class="flex items-center justify-center">
                <div class="flex h-6 w-6 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900">
                  <span class="text-sm font-medium text-amber-600 dark:text-amber-400">?</span>
                </div>
              </div>
            {/if}
          {/if}
        </svelte:fragment>

        <svelte:fragment slot="expanded" let:row>
          {@const conditionTypeLabels: Record<string, string> = {
					'release_title': 'Release Title',
					'source': 'Source',
					'resolution': 'Resolution',
					'quality_modifier': 'Quality Modifier',
					'language': 'Language',
					'release_group': 'Release Group',
					'release_type': 'Release Type',
					'year': 'Year',
					'edition': 'Edition',
					'indexer_flag': 'Indexer Flag',
					'size': 'Size'
				}}
          {@const groupedConditions = groupConditionsByType(row.conditions)}
          {@const conditionTypes = Object.keys(groupedConditions)}
          {@const allRequiredPass = row.conditions
            .filter((c: Condition) => c.required)
            .every((c: Condition) => c.passes)}
          {@const optionalConditions = row.conditions.filter((c: Condition) => !c.required)}
          {@const optionalPass = optionalConditions.length === 0 || optionalConditions.some((c: Condition) => c.passes)}

          <div class="px-4 py-3">
            {#if row.conditions.length > 0}
              <TestConditionsTable {row} {conditionTypeLabels} {groupedConditions} {conditionTypes} />

              <!-- Parsed Values (collapsed) -->
              <TestParsedValues {row} />
            {:else if !row.parsed}
              <div class="text-sm text-neutral-500 dark:text-neutral-400">
                Parser unavailable - unable to evaluate conditions
              </div>
            {/if}
          </div>
        </svelte:fragment>

        <svelte:fragment slot="actions" let:row>
          <div class="flex items-center justify-end gap-1">
            <TableActionButton
              icon={Pencil}
              title="Edit test case"
              variant="accent"
              on:click={() => {
                if (readOnly) {
                  notifyReadOnly();
                  return;
                }
                goto(
                  `/custom-formats/${$page.params.databaseId}/${$page.params.id}/testing/edit?title=${encodeURIComponent(row.title)}&type=${encodeURIComponent(row.type)}`
                );
              }}
            />
            <form method="POST" action="?/delete" use:enhance>
              <input type="hidden" name="testTitle" value={row.title} />
              <input type="hidden" name="testType" value={row.type} />
              <input type="hidden" name="formatName" value={data.format.name} />
              <input type="hidden" name="layer" value={data.canWriteToBase ? 'base' : 'user'} />
              <TableActionButton
                icon={Trash2}
                title="Delete test case"
                variant="danger"
                on:click={(e) => {
                  if (readOnly) {
                    notifyReadOnly();
                    return;
                  }
                  const form = (e.currentTarget as HTMLElement | null)?.closest('form');
                  if (form) handleDeleteClick(row, form);
                }}
              />
            </form>
          </div>
        </svelte:fragment>
      </ExpandableTable>
    {/if}
  </div>
</div>

<!-- Delete Confirmation Modal -->
<Modal
  open={showDeleteModal}
  header="Delete Test Case"
  bodyMessage={testToDelete ? `Are you sure you want to delete the test case "${testToDelete.title}"?` : ''}
  confirmText="Delete"
  cancelText="Cancel"
  confirmDanger={true}
  on:confirm={handleDeleteConfirm}
  on:cancel={handleDeleteCancel}
/>
