<script lang="ts">
  import { enhance } from '$app/forms';
  import { tick, type ComponentType } from 'svelte';
  import { Save, Trash2, Loader2 } from 'lucide-svelte';
  import StickyCard from '#ui/card/StickyCard.svelte';
  import Button from '#ui/button/Button.svelte';
  import Modal from '#ui/modal/Modal.svelte';
  import { alertStore } from '#alerts/store.ts';
  import { isDirty, markClean, clear } from '#lib/client/stores/dirty.ts';
  import {
    interpretEntityFormActionResult,
    isEntityFormSaveDisabled,
    resolveEntitySubmitText,
    resolveEntityWriteLayer,
    type EntityFormMode,
    type SaveRedirectResetStrategy,
  } from './entityFormShellLogic.ts';

  type EnhanceSubmit = NonNullable<Parameters<typeof enhance>[1]>;

  export let mode: EntityFormMode;
  export let title: string;
  export let description: string;
  export let headingLevel: 'h1' | 'h2' = 'h2';
  export let canWriteToBase: boolean = false;
  export let actionUrl: string = '';
  export let deleteActionUrl: string = '?/delete';
  export let isValid: boolean = true;
  export let submitText: string | undefined = undefined;
  export let savingText: string | undefined = undefined;
  export let onCancel: (() => void) | undefined = undefined;
  export let cancelIcon: ComponentType | null = null;
  export let saveSuccessMessage: string;
  export let saveErrorMessage: string = 'Operation failed';
  export let saveRedirectReset: SaveRedirectResetStrategy = 'markClean';
  export let deleteSuccessMessage: string;
  export let deleteErrorMessage: string = 'Failed to delete';
  export let confirmDelete: boolean = true;
  export let deleteModalHeader: string = 'Delete';
  export let deleteModalMessage: string = 'Are you sure you want to delete this item? This action cannot be undone.';
  export let detachedForm: boolean = false;
  export let wrapperClass: string = 'space-y-6';
  export let formClass: string = 'md:px-4';

  let saving = false;
  let deleting = false;
  let saveQueued = false;
  let deleteQueued = false;
  let showDeleteConfirmModal = false;

  $: writeLayer = resolveEntityWriteLayer(canWriteToBase);

  let mainFormElement: HTMLFormElement;
  let deleteFormElement: HTMLFormElement;

  $: saveDisabled = isEntityFormSaveDisabled({
    mode,
    saving: saving || saveQueued,
    deleting: deleting || deleteQueued,
    isValid,
    dirty: $isDirty,
  });

  $: deleteDisabled = deleting || deleteQueued || saving || saveQueued;

  $: submitButtonText = resolveEntitySubmitText({
    mode,
    saving,
    submitText,
    savingText,
  });

  async function handleSaveClick() {
    if (saveDisabled) return;
    saveQueued = true;
    try {
      await tick();
      mainFormElement?.requestSubmit();
    } finally {
      saveQueued = false;
    }
  }

  async function submitDelete() {
    if (deleteDisabled) return;
    deleteQueued = true;
    try {
      await tick();
      deleteFormElement?.requestSubmit();
    } finally {
      deleteQueued = false;
    }
  }

  function handleDeleteClick() {
    if (deleteDisabled) return;
    if (confirmDelete) {
      showDeleteConfirmModal = true;
    } else {
      void submitDelete();
    }
  }

  async function handleDeleteConfirm() {
    showDeleteConfirmModal = false;
    await submitDelete();
  }

  function handleDeleteCancel() {
    showDeleteConfirmModal = false;
  }

  const handleSaveEnhance: EnhanceSubmit = ({ cancel }) => {
    if (isEntityFormSaveDisabled({ mode, saving, deleting, isValid, dirty: $isDirty })) {
      cancel();
      return;
    }
    saving = true;
    return async ({ result, update: formUpdate }) => {
      try {
        const outcome = interpretEntityFormActionResult({
          resultType: result.type,
          data: result.type === 'failure' ? result.data : undefined,
          successMessage: saveSuccessMessage,
          errorFallback: saveErrorMessage,
          resetOnRedirect: saveRedirectReset,
        });
        if (outcome.toastType && outcome.toastMessage) {
          alertStore.add(outcome.toastType, outcome.toastMessage);
        }
        if (outcome.resetDirty === 'clear') {
          clear();
        } else if (outcome.resetDirty === 'markClean') {
          markClean();
        }
        await formUpdate();
      } finally {
        saving = false;
      }
    };
  };

  const handleDeleteEnhance: EnhanceSubmit = ({ cancel }) => {
    if (deleting || saving) {
      cancel();
      return;
    }
    deleting = true;
    return async ({ result, update: formUpdate }) => {
      try {
        const outcome = interpretEntityFormActionResult({
          resultType: result.type,
          data: result.type === 'failure' ? result.data : undefined,
          successMessage: deleteSuccessMessage,
          errorFallback: deleteErrorMessage,
          resetOnRedirect: 'markClean',
        });
        if (outcome.toastType && outcome.toastMessage) {
          alertStore.add(outcome.toastType, outcome.toastMessage);
        }
        if (outcome.resetDirty === 'markClean') {
          markClean();
        }
        await formUpdate();
      } finally {
        deleting = false;
      }
    };
  };
</script>

<div class={wrapperClass}>
  <StickyCard position="top">
    <svelte:fragment slot="left">
      <div>
        {#if headingLevel === 'h1'}
          <h1 class="text-xl font-semibold text-neutral-900 dark:text-neutral-50">{title}</h1>
        {:else}
          <h2 class="text-lg font-semibold text-neutral-900 dark:text-neutral-50">{title}</h2>
        {/if}
        <p class="text-sm text-neutral-600 dark:text-neutral-400">{description}</p>
      </div>
    </svelte:fragment>
    <svelte:fragment slot="right">
      <div class="flex items-center gap-2">
        <slot name="header-actions" />
        {#if mode === 'edit'}
          <Button
            disabled={deleteDisabled}
            icon={deleting ? Loader2 : Trash2}
            iconColor="text-red-600 dark:text-red-400"
            text={deleting ? 'Deleting...' : 'Delete'}
            on:click={handleDeleteClick}
          />
        {/if}
        {#if onCancel}
          <Button text="Cancel" icon={cancelIcon} on:click={onCancel} />
        {/if}
        <Button
          disabled={saveDisabled}
          icon={saving ? Loader2 : Save}
          iconColor="text-blue-600 dark:text-blue-400"
          text={submitButtonText}
          on:click={handleSaveClick}
        />
      </div>
    </svelte:fragment>
  </StickyCard>

  {#if detachedForm}
    <div class={formClass}>
      <slot />
    </div>
  {:else}
    <form
      bind:this={mainFormElement}
      method="POST"
      action={actionUrl}
      class={formClass}
      use:enhance={handleSaveEnhance}
    >
      <slot name="hidden-fields" />
      <input type="hidden" name="layer" value={writeLayer} />
      <slot />
    </form>
  {/if}

  <slot name="after-form" />
</div>

{#if detachedForm}
  <form bind:this={mainFormElement} method="POST" action={actionUrl} class="hidden" use:enhance={handleSaveEnhance}>
    <slot name="hidden-fields" />
    <input type="hidden" name="layer" value={writeLayer} />
  </form>
{/if}

{#if mode === 'edit'}
  <form
    bind:this={deleteFormElement}
    method="POST"
    action={deleteActionUrl}
    class="hidden"
    use:enhance={handleDeleteEnhance}
  >
    <slot name="delete-fields" />
    <input type="hidden" name="layer" value={writeLayer} />
  </form>
{/if}

{#if mode === 'edit' && confirmDelete}
  <Modal
    open={showDeleteConfirmModal}
    header={deleteModalHeader}
    bodyMessage={deleteModalMessage}
    confirmText="Delete"
    cancelText="Cancel"
    confirmDanger={true}
    confirmDisabled={deleting}
    loading={deleting}
    on:confirm={handleDeleteConfirm}
    on:cancel={handleDeleteCancel}
  />
{/if}
