<script lang="ts">
  import { enhance } from '$app/forms';
  import { alertStore } from '#alerts/store.ts';
  import { Plus, Trash2, Bell, BellOff, Send, Loader2, Pencil } from 'lucide-svelte';
  import Modal from '#ui/modal/Modal.svelte';
  import NotificationHistory from './components/NotificationHistory.svelte';
  import PageTitle from '#ui/meta/PageTitle.svelte';
  import Table from '#ui/table/Table.svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import type { Column } from '#ui/table/types.ts';
  import { getProviderIcon } from './components/providerIcons';
  import { getProviderDescriptor } from '#shared/notifications/providers.ts';
  import Button from '#ui/button/Button.svelte';
  import type { PageData } from './$types';

  export let data: PageData;

  type Service = (typeof data.services)[0];

  const columns: Column<Service>[] = [
    { key: 'name', header: 'Service', sortable: true },
    { key: 'service_type', header: 'Type', sortable: true },
    { key: 'enabled', header: 'Status', sortable: true },
    { key: 'stats', header: 'Stats' },
  ];

  // Modal state
  let showDeleteModal = false;
  let selectedService: string | null = null;
  let selectedServiceName: string | null = null;
  let deleteFormRef: HTMLFormElement | null = null;

  // Test notification loading state
  let testingServiceId: string | null = null;

  // Enable/disable loading state
  let togglingServiceId: string | null = null;

  function openDeleteModal(id: string, name: string, formRef: HTMLFormElement) {
    selectedService = id;
    selectedServiceName = name;
    deleteFormRef = formRef;
    showDeleteModal = true;
  }

  function confirmDelete() {
    if (deleteFormRef) {
      deleteFormRef.requestSubmit();
    }
    showDeleteModal = false;
    selectedService = null;
    selectedServiceName = null;
    deleteFormRef = null;
  }

  function cancelDelete() {
    showDeleteModal = false;
    selectedService = null;
    selectedServiceName = null;
    deleteFormRef = null;
  }

  function formatSuccessRate(rate: number): string {
    return rate.toFixed(1) + '%';
  }
</script>

<PageTitle parts={['Notifications', 'Settings']} />

<div class="p-4 md:p-8">
  <!-- Header -->
  <div class="mb-8">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 class="text-2xl font-bold text-neutral-900 md:text-3xl dark:text-neutral-50">Notifications</h1>
        <p class="mt-2 text-base text-neutral-600 md:mt-3 md:text-lg dark:text-neutral-400">
          Manage notification services and delivery settings
        </p>
      </div>

      <!-- Add Service Button -->
      <Button
        href="/settings/notifications/new"
        icon={Plus}
        iconColor="text-blue-600 dark:text-blue-400"
        text="Add Service"
        variant="secondary"
      />
    </div>
  </div>

  <!-- Services Table -->
  <Table
    {columns}
    data={data.services}
    emptyMessage="No notification services configured. Click 'Add Service' to get started."
    compact
    responsive
  >
    <svelte:fragment slot="cell" let:row let:column>
      {#if column.key === 'name'}
        <span class="font-medium">{row.name}</span>
      {:else if column.key === 'service_type'}
        <div class="flex items-center gap-2">
          {#each [getProviderIcon(row.service_type)] as icon}
            {#if icon.kind === 'svg'}
              <svg
                role="img"
                viewBox="0 0 24 24"
                class="h-4 w-4 text-neutral-600 dark:text-neutral-400"
                fill="currentColor"
              >
                <path d={icon.path} />
              </svg>
            {:else}
              <svelte:component this={icon.component} size={16} class="text-neutral-600 dark:text-neutral-400" />
            {/if}
          {/each}
          <span>{getProviderDescriptor(row.service_type)?.label ?? row.service_type}</span>
        </div>
      {:else if column.key === 'enabled'}
        <Badge variant={row.enabled ? 'success' : 'neutral'} icon={row.enabled ? Bell : BellOff}>
          {row.enabled ? 'Enabled' : 'Disabled'}
        </Badge>
      {:else if column.key === 'stats'}
        {#if row.successCount + row.failedCount > 0}
          <span class="text-xs">
            <span class="text-green-600 dark:text-green-400">{row.successCount}</span>
            /
            <span class="text-red-600 dark:text-red-400">{row.failedCount}</span>
          </span>
        {:else}
          <span class="text-neutral-400 dark:text-neutral-500">-</span>
        {/if}
      {/if}
    </svelte:fragment>

    <svelte:fragment slot="actions" let:row>
      <div class="flex items-center gap-1">
        <!-- Test Button -->
        <form
          method="POST"
          action="?/testNotification"
          use:enhance={() => {
            testingServiceId = row.id;
            return async ({ result, update }) => {
              if (result.type === 'failure' && result.data) {
                alertStore.add(
                  'error',
                  (result.data as { error?: string }).error || 'Failed to send test notification'
                );
              } else if (result.type === 'success') {
                alertStore.add('success', 'Test notification sent successfully');
              }
              testingServiceId = null;
              await update();
            };
          }}
        >
          <input type="hidden" name="id" value={row.id} />
          <button
            type="submit"
            disabled={testingServiceId === row.id}
            class="text-accent-600 dark:text-accent-400 inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-neutral-300 bg-white transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:hover:bg-neutral-700"
            title="Send test notification"
          >
            {#if testingServiceId === row.id}
              <Loader2 size={12} class="animate-spin" />
            {:else}
              <Send size={12} />
            {/if}
          </button>
        </form>

        <!-- Enable/Disable Button -->
        <form
          method="POST"
          action="?/toggleEnabled"
          use:enhance={() => {
            const enabling = !row.enabled;
            togglingServiceId = row.id;
            return async ({ result, update }) => {
              if (result.type === 'failure' && result.data) {
                alertStore.add('error', (result.data as { error?: string }).error || 'Failed to update service');
              } else if (result.type === 'success') {
                alertStore.add('success', `Service ${enabling ? 'enabled' : 'disabled'} successfully`);
              }
              await update();
              togglingServiceId = null;
            };
          }}
        >
          <input type="hidden" name="id" value={row.id} />
          <input type="hidden" name="enabled" value={row.enabled ? 'false' : 'true'} />
          <button
            type="submit"
            disabled={togglingServiceId === row.id}
            class="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-neutral-300 bg-white text-neutral-600 transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-700"
            title={row.enabled ? 'Disable service' : 'Enable service'}
          >
            {#if togglingServiceId === row.id}
              <Loader2 size={12} class="animate-spin" />
            {:else if row.enabled}
              <BellOff size={12} />
            {:else}
              <Bell size={12} />
            {/if}
          </button>
        </form>

        <!-- Edit Button -->
        <a
          href="/settings/notifications/edit/{row.id}"
          class="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-neutral-300 bg-white text-neutral-600 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-700"
          title="Edit service"
        >
          <Pencil size={12} />
        </a>

        <!-- Delete Button -->
        <form
          method="POST"
          action="?/delete"
          use:enhance={() => {
            return async ({ result, update }) => {
              if (result.type === 'failure' && result.data) {
                alertStore.add('error', (result.data as { error?: string }).error || 'Failed to delete service');
              } else if (result.type === 'success') {
                alertStore.add('success', 'Service deleted successfully');
              }
              await update();
            };
          }}
        >
          <input type="hidden" name="id" value={row.id} />
          <button
            type="button"
            on:click={(e) => {
              const form = e.currentTarget.closest('form');
              if (form) openDeleteModal(row.id, row.name, form);
            }}
            class="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-neutral-300 bg-white text-red-600 transition-colors hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-red-400 dark:hover:bg-neutral-700"
            title="Delete service"
          >
            <Trash2 size={12} />
          </button>
        </form>
      </div>
    </svelte:fragment>
  </Table>

  <!-- Notification History Component -->
  <div class="mt-8">
    <NotificationHistory history={data.history} services={data.services} />
  </div>
</div>

<!-- Delete Confirmation Modal -->
<Modal
  open={showDeleteModal}
  header="Delete Service"
  bodyMessage="Are you sure you want to delete this notification service? This action cannot be undone.{selectedServiceName
    ? `\n\nService: ${selectedServiceName}`
    : ''}"
  confirmText="Delete Service"
  cancelText="Cancel"
  confirmDanger={true}
  on:confirm={confirmDelete}
  on:cancel={cancelDelete}
/>
