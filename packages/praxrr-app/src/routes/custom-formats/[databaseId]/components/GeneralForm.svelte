<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '#stores/page.ts';
  import { tick } from 'svelte';
  import { Save, Loader2, Trash2 } from 'lucide-svelte';
  import DisclosureSection from '#ui/form/DisclosureSection.svelte';
  import FormInput from '#ui/form/FormInput.svelte';
  import MarkdownInput from '#ui/form/MarkdownInput.svelte';
  import TagInput from '#ui/form/TagInput.svelte';
  import Toggle from '#ui/toggle/Toggle.svelte';
  import Modal from '#ui/modal/Modal.svelte';
  import StickyCard from '#ui/card/StickyCard.svelte';
  import Button from '#ui/button/Button.svelte';
  import ComplexityProgressionHint from '#ui/complexity/ComplexityProgressionHint.svelte';
  import ComplexityTierProvider from '#ui/complexity/ComplexityTierProvider.svelte';
  import ComplexityTierSelector from '#ui/complexity/ComplexityTierSelector.svelte';
  import {
    CF_CONDITIONS,
    CF_SCORING,
    CF_NEGATION_AND_GROUPS,
    type SectionModeMap,
  } from '#shared/disclosure/sectionKeys.ts';
  import type { SectionTierMap } from '#shared/complexity/tiers.ts';
  import type { components } from '#api/v1.d.ts';
  import { alertStore } from '#alerts/store.ts';
  import { current, isDirty, initEdit, initCreate, update, markClean } from '#lib/client/stores/dirty.ts';
  import DependencyImpact from '#ui/graph/DependencyImpact.svelte';
  import { formatCascadeSummary } from '#ui/graph/cascadeSummary.ts';

  // Form data shape
  interface GeneralFormData {
    [key: string]: unknown;
    name: string;
    tags: string[];
    description: string;
    includeInRename: boolean;
  }

  // Props
  export let mode: 'create' | 'edit';
  export let canWriteToBase: boolean = false;
  export let actionUrl: string = '';
  export let initialData: GeneralFormData;

  // Event handlers
  export let onCancel: (() => void) | undefined = undefined;

  const sectionTiers: SectionTierMap = $page.data.customFormatSectionTiers ?? {};
  $: sectionModes = ($page.data.customFormatSectionModes ?? {}) as SectionModeMap;

  const defaults: GeneralFormData = {
    name: '',
    tags: [],
    description: '',
    includeInRename: false,
  };

  if (mode === 'create') {
    initCreate(initialData ?? defaults);
  } else {
    initEdit(initialData);
  }

  // Loading states
  let saving = false;
  let deleting = false;

  // Layer selection
  let selectedLayer: 'user' | 'base' = canWriteToBase ? 'base' : 'user';
  let deleteLayer: 'user' | 'base' = canWriteToBase ? 'base' : 'user';

  // Modal state
  let showDeleteConfirmModal = false;
  let mainFormElement: HTMLFormElement;
  let deleteFormElement: HTMLFormElement;

  // Display text based on mode
  $: title = mode === 'create' ? 'New Custom Format' : 'General';
  $: description_ =
    mode === 'create' ? `After saving, you'll be able to add conditions and tests.` : `Update custom format settings`;
  $: submitButtonText = mode === 'create' ? 'Create' : 'Save Changes';
  $: enableComplexityTiers = mode === 'edit' && !!$page.data.customFormatSectionTiers;

  // Reactive getters for current values
  $: name = ($current.name ?? '') as string;
  $: tags = ($current.tags ?? []) as string[];
  $: description = ($current.description ?? '') as string;
  $: includeInRename = ($current.includeInRename ?? false) as boolean;

  // Validation
  $: isValid = name.trim() !== '';

  // Reverse-dependency impact (eager-loaded server-side) for the "Used by" panel and the
  // cascade-aware delete-confirm copy.
  $: impact = ($page.data.impact ?? null) as components['schemas']['GraphImpactResponse'] | null;
  $: deleteMessage =
    `Are you sure you want to delete "${name}"? This action cannot be undone.` +
    (impact && impact.hasDownstream
      ? ` ${formatCascadeSummary(impact, { verb: 'Deleting', entityLabel: 'this custom format', effect: 'removes those scores' })}`
      : '');

  async function handleSaveClick() {
    selectedLayer = canWriteToBase ? 'base' : 'user';
    await tick();
    mainFormElement?.requestSubmit();
  }

  function handleDeleteClick() {
    showDeleteConfirmModal = true;
  }

  async function handleDeleteConfirm() {
    showDeleteConfirmModal = false;
    deleteLayer = canWriteToBase ? 'base' : 'user';
    await tick();
    deleteFormElement?.requestSubmit();
  }
</script>

<ComplexityTierProvider sectionKey={CF_CONDITIONS} initialTier={sectionTiers[CF_CONDITIONS] ?? 'beginner'}>
  <div class="space-y-6">
    <!-- Header with actions -->
    <StickyCard position="top">
      <svelte:fragment slot="left">
        <h2 class="text-lg font-semibold text-neutral-900 dark:text-neutral-50">{title}</h2>
        <p class="text-sm text-neutral-600 dark:text-neutral-400">{description_}</p>
      </svelte:fragment>
      <svelte:fragment slot="right">
        <div class="flex items-center gap-2">
          {#if enableComplexityTiers}
            <ComplexityTierSelector />
          {/if}
          {#if mode === 'edit'}
            <Button
              disabled={deleting}
              icon={deleting ? Loader2 : Trash2}
              iconColor="text-red-600 dark:text-red-400"
              text={deleting ? 'Deleting...' : 'Delete'}
              on:click={handleDeleteClick}
            />
          {/if}
          {#if onCancel}
            <Button text="Cancel" on:click={onCancel} />
          {/if}
          <Button
            disabled={saving || !isValid || !$isDirty}
            icon={saving ? Loader2 : Save}
            iconColor="text-blue-600 dark:text-blue-400"
            text={saving ? (mode === 'create' ? 'Creating...' : 'Saving...') : submitButtonText}
            on:click={handleSaveClick}
          />
        </div>
      </svelte:fragment>
    </StickyCard>

    <form
      bind:this={mainFormElement}
      method="POST"
      action={actionUrl}
      class="md:px-4"
      use:enhance={() => {
        saving = true;
        return async ({ result, update: formUpdate }) => {
          if (result.type === 'failure' && result.data) {
            alertStore.add('error', (result.data as { error?: string }).error || 'Operation failed');
          } else if (result.type === 'redirect') {
            alertStore.add('success', mode === 'create' ? 'Custom format created!' : 'Custom format updated!');
            // Mark as clean so navigation guard doesn't trigger
            initEdit($current as GeneralFormData);
          }
          await formUpdate();
          saving = false;
        };
      }}
    >
      <!-- Hidden fields for form data -->
      <input type="hidden" name="tags" value={JSON.stringify(tags)} />
      <input type="hidden" name="layer" value={selectedLayer} />
      <input type="hidden" name="includeInRename" value={includeInRename} />

      <div class="space-y-6">
        {#if enableComplexityTiers}
          <ComplexityProgressionHint />
        {/if}

        <!-- Name -->
        <FormInput
          label="Name"
          name="name"
          value={name}
          required
          description="The name of this custom format"
          placeholder="Enter custom format name"
          on:input={(e) => update('name', e.detail)}
        />

        <!-- Description -->
        <MarkdownInput
          id="description"
          name="description"
          label="Description"
          description="Add any notes or details about this custom format's purpose and configuration."
          value={description}
          onchange={(v) => update('description', v)}
        />

        <!-- Tags -->
        <div class="space-y-2">
          <div class="block text-sm font-medium text-neutral-900 dark:text-neutral-100">Tags</div>
          <p class="text-xs text-neutral-600 dark:text-neutral-400">
            Add tags to organize and categorize this custom format.
          </p>
          <TagInput {tags} onchange={(newTags) => update('tags', newTags)} />
        </div>

        <!-- Include In Rename -->
        <div class="space-y-2">
          <div class="block text-sm font-medium text-neutral-900 dark:text-neutral-100">Include In Rename</div>
          <p class="text-xs text-neutral-600 dark:text-neutral-400">
            When enabled, this custom format's name will be included in the renamed filename.
          </p>
          <Toggle
            checked={includeInRename}
            ariaLabel="Include in rename"
            label={includeInRename ? 'Enabled' : 'Disabled'}
            color="accent"
            on:change={(e) => update('includeInRename', e.detail)}
          />
        </div>

        {#if mode === 'edit'}
          <DependencyImpact {impact} heading="Used by quality profiles" />
        {/if}

        <DisclosureSection
          sectionKey={CF_CONDITIONS}
          sectionTitle="Conditions"
          sectionHint="Advanced match-condition builder controls."
          initialMode={sectionModes[CF_CONDITIONS]}
        >
          <div slot="advanced" class="space-y-2">
            <p class="text-sm text-neutral-600 dark:text-neutral-400">
              Define required and optional criteria, including negated and grouped condition strategies.
            </p>
            {#if $page.params.id}
              <a
                class="inline-flex rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
                href={`/custom-formats/${$page.params.databaseId}/${$page.params.id}/conditions`}
              >
                Open Conditions
              </a>
            {/if}
          </div>
        </DisclosureSection>

        <ComplexityTierProvider sectionKey={CF_SCORING} initialTier={sectionTiers[CF_SCORING] ?? 'beginner'}>
          <DisclosureSection
            sectionKey={CF_SCORING}
            sectionTitle="Scoring"
            sectionHint="Score application and weighting controls."
            initialMode={sectionModes[CF_SCORING]}
          >
            <div slot="advanced" class="space-y-2">
              <p class="text-sm text-neutral-600 dark:text-neutral-400">
                Adjust score impact and weighting by managing custom format rules in quality profiles.
              </p>
              {#if $page.params.id}
                <a
                  class="inline-flex rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
                  href={`/quality-profiles/${$page.params.databaseId}`}
                >
                  Open Quality Profiles
                </a>
              {/if}
            </div>
          </DisclosureSection>
        </ComplexityTierProvider>

        <ComplexityTierProvider
          sectionKey={CF_NEGATION_AND_GROUPS}
          initialTier={sectionTiers[CF_NEGATION_AND_GROUPS] ?? 'beginner'}
        >
          <DisclosureSection
            sectionKey={CF_NEGATION_AND_GROUPS}
            sectionTitle="Negation and Groups"
            sectionHint="Negation/grouping and nested condition controls."
            initialMode={sectionModes[CF_NEGATION_AND_GROUPS]}
          >
            <div slot="advanced" class="space-y-2">
              <p class="text-sm text-neutral-600 dark:text-neutral-400">
                Configure advanced negations and nested condition groups for precise matching.
              </p>
              {#if $page.params.id}
                <a
                  class="inline-flex rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
                  href={`/custom-formats/${$page.params.databaseId}/${$page.params.id}/conditions`}
                >
                  Configure Condition Groups
                </a>
              {/if}
            </div>
          </DisclosureSection>
        </ComplexityTierProvider>
      </div>
    </form>

    <!-- Hidden delete form -->
    {#if mode === 'edit'}
      <form
        bind:this={deleteFormElement}
        method="POST"
        action="?/delete"
        class="hidden"
        use:enhance={() => {
          deleting = true;
          return async ({ result, update: formUpdate }) => {
            if (result.type === 'failure' && result.data) {
              alertStore.add('error', (result.data as { error?: string }).error || 'Failed to delete');
            } else if (result.type === 'redirect') {
              alertStore.add('success', 'Custom format deleted');
              markClean();
            }
            await formUpdate();
            deleting = false;
          };
        }}
      >
        <input type="hidden" name="layer" value={deleteLayer} />
      </form>
    {/if}
  </div>
</ComplexityTierProvider>

<!-- Delete Confirmation Modal -->
{#if mode === 'edit'}
  <Modal
    open={showDeleteConfirmModal}
    header="Delete Custom Format"
    bodyMessage={deleteMessage}
    confirmText="Delete"
    cancelText="Cancel"
    confirmDanger={true}
    on:confirm={handleDeleteConfirm}
    on:cancel={() => (showDeleteConfirmModal = false)}
  />
{/if}
