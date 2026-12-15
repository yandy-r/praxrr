<script lang="ts">
  import { onMount } from 'svelte';
  import { enhance } from '$app/forms';
  import AdoptModal from './AdoptModal.svelte';
  import CleanupModal from './CleanupModal.svelte';
  import InstanceFormHeader from './InstanceFormHeader.svelte';
  import InstanceTypeField from './InstanceTypeField.svelte';
  import InstanceNameStatusFields from './InstanceNameStatusFields.svelte';
  import InstanceConnectionFields from './InstanceConnectionFields.svelte';
  import InstanceAdvancedFields from './InstanceAdvancedFields.svelte';
  import { alertStore } from '#alerts/store.ts';
  import { isDirty, initEdit, current, clear, markClean } from '#lib/client/stores/dirty.ts';
  import { isValidExternalUrl } from '#lib/client/validation/arrUrls.ts';
  import type { ArrInstance } from '#db/queries/arrInstances.ts';
  import { page } from '#stores/page.ts';
  import DisclosureSection from '#ui/form/DisclosureSection.svelte';
  import { ARR_CONNECTION_DETAILS } from '#shared/disclosure/sectionKeys.ts';
  import type { SectionModeMap } from '#shared/disclosure/sectionKeys.ts';
  import Modal from '#ui/modal/Modal.svelte';
  import DirtyModal from '#ui/modal/DirtyModal.svelte';
  import { isArrAppType, supportsArrSyncSurface, supportsArrWorkflow } from '#shared/arr/capabilities.ts';
  import {
    parseTags,
    typeOptions,
    downstreamWorkflowSurfaces,
    downstreamSyncSurfaces,
    workflowLabels,
    syncLabels,
    appPorts,
    defaultUrlHint,
    externalUrlHints,
    joinLabels,
    copyApiKeyToClipboard,
  } from './instanceFormHelpers.ts';

  // Props
  export let mode: 'create' | 'edit';
  export let instance: ArrInstance | undefined = undefined;
  export let initialType: string = '';
  export let canEditCoreConnectionFields = true;
  export let canDelete = true;
  export let hasStoredApiKey = false;
  export let apiKeyMasked = '';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export let form: any = undefined;

  onMount(() => {
    if (mode === 'edit' && instance) {
      initEdit({
        name: instance.name,
        type: instance.type,
        url: instance.url,
        externalUrl: instance.external_url ?? '',
        apiKey: '', // Never pre-populate for security
        enabled: instance.enabled ? 'true' : 'false',
        tags: JSON.stringify(parseTags(instance.tags)),
        pruneRemovedManaged: instance.prune_removed_managed === 1,
      });
    } else {
      // Treat create mode as clean until the user actually edits fields.
      // This avoids false "stay/discard" prompts when navigating away untouched.
      initEdit({
        name: '',
        type: initialType,
        url: '',
        externalUrl: '',
        apiKey: '',
        enabled: 'true',
        tags: '[]',
      });
    }
    return () => clear();
  });

  $: name = ($current.name ?? '') as string;
  $: type = ($current.type ?? '') as string;
  $: url = ($current.url ?? '') as string;
  $: externalUrl = ($current.externalUrl ?? '') as string;
  $: apiKey = ($current.apiKey ?? '') as string;
  $: enabled = ($current.enabled ?? 'true') as string;
  $: tags = JSON.parse(($current.tags ?? '[]') as string) as string[];
  $: pruneRemovedManaged = ($current.pruneRemovedManaged ?? false) as boolean;
  $: externalUrlValidationError = isValidExternalUrl(externalUrl) ? '' : 'External URL must be a valid http(s) URL.';
  $: lockCoreFields = mode === 'edit' && !canEditCoreConnectionFields;
  $: canSubmit =
    $isDirty &&
    !!name &&
    !!url &&
    (lockCoreFields || !!apiKey) &&
    (mode === 'edit' || !!type) &&
    !externalUrlValidationError;

  // UI state
  let saving = false;
  let testing = false;
  let deleting = false;
  let showDeleteModal = false;
  let showCleanupModal = false;
  let showAdoptModal = false;
  let activeRevealedApiKey = '';
  let revealSubmitButton: HTMLButtonElement | null = null;
  let revealInProgress = false;
  let revealPurpose: 'reveal' | 'copy' | null = null;
  let isStoredApiKeyRevealed = false;
  let storedApiKeyDisplayValue = '';

  // Manual test connection
  async function testConnection() {
    if (!canEditCoreConnectionFields) {
      return;
    }

    if (!type || !url || !apiKey) {
      alertStore.add('error', 'Please fill in Type, URL, and API Key');
      return;
    }

    testing = true;
    try {
      const response = await fetch('/arr/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, url, apiKey }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || result.message || 'Connection test failed');
      }

      alertStore.add('success', 'Connection successful!');
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Connection test failed';
      alertStore.add('error', errorMessage);
    } finally {
      testing = false;
    }
  }

  // Test connection and submit if successful
  async function handleSave() {
    if (mode === 'edit' && !canEditCoreConnectionFields) {
      saving = true;
      const saveForm = document.getElementById('save-form');
      if (saveForm instanceof HTMLFormElement) {
        saveForm.requestSubmit();
      }
      return;
    }

    if (!type || !url || !apiKey) {
      alertStore.add('error', 'Please fill in Type, URL, and API Key');
      return;
    }

    saving = true;

    try {
      const response = await fetch('/arr/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, url, apiKey }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || result.message || 'Connection test failed');
      }

      // Connection successful, submit the form
      const saveForm = document.getElementById('save-form');
      if (saveForm instanceof HTMLFormElement) {
        saveForm.requestSubmit();
      }
    } catch (error) {
      saving = false;
      const errorMessage = error instanceof Error ? error.message : 'Connection test failed';
      alertStore.add('error', errorMessage);
    }
  }

  function requestApiKeyReveal(purpose: 'reveal' | 'copy') {
    if (revealInProgress) {
      return;
    }

    if (!hasStoredApiKey || !revealSubmitButton) {
      alertStore.add('error', 'Unable to retrieve API key');
      return;
    }

    revealPurpose = purpose;
    revealInProgress = true;
    revealSubmitButton.click();
  }

  function toggleStoredApiKeyReveal() {
    if (!hasStoredApiKey) {
      alertStore.add('error', 'Unable to retrieve API key');
      return;
    }

    if (isStoredApiKeyRevealed) {
      isStoredApiKeyRevealed = false;
      activeRevealedApiKey = '';
      return;
    }

    if (activeRevealedApiKey) {
      isStoredApiKeyRevealed = true;
      return;
    }

    requestApiKeyReveal('reveal');
  }

  async function copyStoredApiKey() {
    if (!hasStoredApiKey) {
      alertStore.add('error', 'Unable to retrieve API key');
      return;
    }

    if (!activeRevealedApiKey) {
      requestApiKeyReveal('copy');
      return;
    }

    await copyApiKeyToClipboard(activeRevealedApiKey);
  }

  let lastFormId: unknown = null;
  $: if (form && form !== lastFormId) {
    lastFormId = form;
    revealInProgress = false;
    if (form.revealedApiKey) {
      if (revealPurpose === 'copy') {
        void copyApiKeyToClipboard(form.revealedApiKey);
      } else {
        activeRevealedApiKey = form.revealedApiKey;
        isStoredApiKeyRevealed = true;
      }
      revealPurpose = null;
    }
    if (form.success) {
      alertStore.add('success', 'Settings saved successfully');
      isStoredApiKeyRevealed = false;
      activeRevealedApiKey = '';
      // Reset dirty state with new values (keep apiKey empty)
      initEdit({
        name,
        type,
        url,
        externalUrl: externalUrl.trim(),
        apiKey: '',
        enabled,
        tags: JSON.stringify(tags),
        pruneRemovedManaged,
      });
    }
    if (form.error) {
      revealPurpose = null;
      alertStore.add('error', form.error);
    }
  }
  $: storedApiKeyDisplayValue = hasStoredApiKey
    ? isStoredApiKeyRevealed && activeRevealedApiKey
      ? activeRevealedApiKey
      : apiKeyMasked || '••••••••'
    : '';

  // Display text based on mode
  $: selectedAppType = isArrAppType(type) ? type : null;
  $: unsupportedWorkflowLabels = selectedAppType
    ? downstreamWorkflowSurfaces
        .filter((workflow) => !supportsArrWorkflow(selectedAppType, workflow))
        .map((workflow) => workflowLabels[workflow])
    : [];
  $: unsupportedSyncLabels = selectedAppType
    ? downstreamSyncSurfaces
        .filter((surface) => !supportsArrSyncSurface(selectedAppType, surface))
        .map((surface) => syncLabels[surface])
    : [];
  $: supportedWorkflowLabels = selectedAppType
    ? downstreamWorkflowSurfaces
        .filter((workflow) => supportsArrWorkflow(selectedAppType, workflow))
        .map((workflow) => workflowLabels[workflow])
    : [];
  $: supportedSyncLabels = selectedAppType
    ? downstreamSyncSurfaces
        .filter((surface) => supportsArrSyncSurface(selectedAppType, surface))
        .map((surface) => syncLabels[surface])
    : [];
  $: selectedAppLabel = selectedAppType
    ? (typeOptions.find((option) => option.value === selectedAppType)?.label ?? 'This app')
    : '';
  $: unsupportedWorkflowSummary = joinLabels(unsupportedWorkflowLabels);
  $: unsupportedSyncSummary = joinLabels(unsupportedSyncLabels);
  $: supportedWorkflowSummary = joinLabels(supportedWorkflowLabels);
  $: supportedSyncSummary = joinLabels(supportedSyncLabels);
  $: unsupportedWorkflowMessage =
    selectedAppType && unsupportedWorkflowLabels.length > 0
      ? `${selectedAppLabel} does not support ${unsupportedWorkflowSummary} in Praxrr yet.${supportedWorkflowLabels.length > 0 ? ` You can still use ${supportedWorkflowSummary}.` : ''}`
      : '';
  $: unsupportedSyncMessage =
    selectedAppType && unsupportedSyncLabels.length > 0
      ? `${selectedAppLabel} does not support ${unsupportedSyncSummary} sync in Praxrr yet.${supportedSyncLabels.length > 0 ? ` You can still configure ${supportedSyncSummary}.` : ''}`
      : '';
  $: urlPlaceholder = selectedAppType ? `http://localhost:${appPorts[selectedAppType]}` : 'http://localhost:7878';
  $: externalUrlPlaceholder = selectedAppType ? externalUrlHints[selectedAppType] : 'https://{arr}.example.com';
  $: urlDescription = selectedAppType
    ? `Use container name if on the same Docker network, e.g. http://${selectedAppType}:${appPorts[selectedAppType]}`
    : defaultUrlHint;
  let didWarnMissingArrSettingsSectionModes = false;
  $: {
    const maybeSectionModes = ($page.data as { arrSettingsSectionModes?: SectionModeMap }).arrSettingsSectionModes;
    if (!didWarnMissingArrSettingsSectionModes && maybeSectionModes == null) {
      console.warn('arrSettingsSectionModes is missing from page data; default hydration may have regressed');
      didWarnMissingArrSettingsSectionModes = true;
    }
  }
  $: arrSectionModes = $page.data.arrSettingsSectionModes;
  $: title = mode === 'create' ? 'Add Instance' : 'Settings';
  $: description =
    mode === 'create'
      ? 'Configure a new Arr app instance. Workflow and sync availability depend on app capabilities.'
      : `Configure connection and sync settings for ${instance?.name || 'this instance'}.`;
</script>

<div class="space-y-6" class:mt-6={mode === 'edit'}>
  <!-- Header -->
  <InstanceFormHeader
    {mode}
    {title}
    {description}
    {saving}
    {deleting}
    {canDelete}
    {canSubmit}
    onDelete={() => (showDeleteModal = true)}
    onCleanup={() => (showCleanupModal = true)}
    onAdopt={() => (showAdoptModal = true)}
    onSave={handleSave}
  />

  <DisclosureSection
    sectionKey={ARR_CONNECTION_DETAILS}
    sectionTitle="Connection Details"
    sectionHint="Optional connection and organization settings."
    initialMode={arrSectionModes[ARR_CONNECTION_DETAILS]}
  >
    <div class="space-y-4">
      <!-- Type Row -->
      <InstanceTypeField {mode} {type} {lockCoreFields} {unsupportedWorkflowMessage} {unsupportedSyncMessage} />
      <!-- Name + Status Row -->
      <InstanceNameStatusFields {mode} {name} {enabled} {pruneRemovedManaged} {lockCoreFields} />
      <InstanceConnectionFields
        {mode}
        {type}
        {url}
        {apiKey}
        {urlPlaceholder}
        {urlDescription}
        {lockCoreFields}
        {canEditCoreConnectionFields}
        {testing}
        {testConnection}
        {storedApiKeyDisplayValue}
        {hasStoredApiKey}
        {revealInProgress}
        {isStoredApiKeyRevealed}
        {copyStoredApiKey}
        {toggleStoredApiKeyReveal}
      />
    </div>

    <svelte:fragment slot="advanced">
      <InstanceAdvancedFields {externalUrl} {externalUrlPlaceholder} {externalUrlValidationError} {tags} />
    </svelte:fragment>
  </DisclosureSection>
</div>

{#if mode === 'edit'}
  <form
    method="POST"
    action="?/revealApiKey"
    class="hidden"
    use:enhance={() => {
      revealInProgress = true;
      return async ({ update: formUpdate }) => {
        await formUpdate({ reset: false });
        revealInProgress = false;
      };
    }}
  >
    <button type="submit" bind:this={revealSubmitButton}>Reveal API key</button>
  </form>
{/if}

<!-- Hidden save form -->
<form
  id="save-form"
  method="POST"
  action={mode === 'edit' ? '?/update' : undefined}
  class="hidden"
  use:enhance={() => {
    saving = true;
    return async ({ result, update: formUpdate }) => {
      if (result.type === 'redirect') {
        // For create mode, clear dirty state before redirect
        clear();
        alertStore.add('success', 'Instance created successfully');
      }
      await formUpdate({ reset: false });
      saving = false;
    };
  }}
>
  <input type="hidden" name="name" value={name} />
  <input type="hidden" name="type" value={type} />
  <input type="hidden" name="url" value={url} />
  <input type="hidden" name="external_url" value={externalUrl.trim()} />
  <input type="hidden" name="api_key" value={lockCoreFields ? '' : apiKey} />
  <input type="hidden" name="enabled" value={enabled === 'true' ? '1' : '0'} />
  <input type="hidden" name="tags" value={JSON.stringify(tags)} />
  {#if mode === 'edit'}
    <input type="hidden" name="prune_removed_managed" value={pruneRemovedManaged ? '1' : '0'} />
  {/if}
</form>

<!-- Hidden delete form (edit mode only) -->
{#if mode === 'edit'}
  <form
    id="delete-form"
    method="POST"
    action="?/delete"
    class="hidden"
    use:enhance={() => {
      deleting = true;
      return async ({ result, update }) => {
        if (result.type === 'failure' && result.data) {
          alertStore.add('error', (result.data as { error?: string }).error || 'Failed to delete');
        } else if (result.type === 'redirect') {
          alertStore.add('success', 'Instance deleted successfully');
          markClean();
        }
        await update();
        deleting = false;
      };
    }}
  ></form>
{/if}

<!-- Delete Confirmation Modal -->
{#if mode === 'edit'}
  <Modal
    open={showDeleteModal}
    header="Delete Instance"
    bodyMessage={`Are you sure you want to delete "${instance?.name}"? This action cannot be undone.`}
    confirmText="Delete"
    cancelText="Cancel"
    confirmDanger={true}
    on:confirm={() => {
      showDeleteModal = false;
      const deleteForm = document.getElementById('delete-form');
      if (deleteForm instanceof HTMLFormElement) {
        deleteForm.requestSubmit();
      }
    }}
    on:cancel={() => (showDeleteModal = false)}
  />
{/if}

<DirtyModal />

<!-- Cleanup and Adopt Modals (edit mode only) -->
{#if mode === 'edit' && instance}
  <CleanupModal bind:open={showCleanupModal} instanceId={instance.id} />
  <AdoptModal bind:open={showAdoptModal} instanceId={instance.id} />
{/if}
