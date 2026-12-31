<script lang="ts">
  import { page } from '#stores/page.ts';
  import DisclosureSection from '#ui/form/DisclosureSection.svelte';
  import EntityFormShell from '#ui/form/EntityFormShell.svelte';
  import FormInput from '#ui/form/FormInput.svelte';
  import MarkdownInput from '#ui/form/MarkdownInput.svelte';
  import TagInput from '#ui/form/TagInput.svelte';
  import Toggle from '#ui/toggle/Toggle.svelte';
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
  import { current, initEdit, initCreate, update } from '#lib/client/stores/dirty.ts';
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

  // Display text based on mode
  $: title = mode === 'create' ? 'New Custom Format' : 'General';
  $: description_ =
    mode === 'create' ? `After saving, you'll be able to add conditions and tests.` : `Update custom format settings`;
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
</script>

<ComplexityTierProvider sectionKey={CF_CONDITIONS} initialTier={sectionTiers[CF_CONDITIONS] ?? 'beginner'}>
  <EntityFormShell
    {mode}
    {title}
    description={description_}
    {canWriteToBase}
    {actionUrl}
    {isValid}
    {onCancel}
    saveSuccessMessage={mode === 'create' ? 'Custom format created!' : 'Custom format updated!'}
    deleteSuccessMessage="Custom format deleted"
    deleteModalHeader="Delete Custom Format"
    deleteModalMessage={deleteMessage}
  >
    <svelte:fragment slot="header-actions">
      {#if enableComplexityTiers}
        <ComplexityTierSelector />
      {/if}
    </svelte:fragment>

    <svelte:fragment slot="hidden-fields">
      <input type="hidden" name="tags" value={JSON.stringify(tags)} />
      <input type="hidden" name="includeInRename" value={includeInRename} />
    </svelte:fragment>

    <div class="space-y-6">
      {#if enableComplexityTiers}
        <ComplexityProgressionHint />
      {/if}

      <FormInput
        label="Name"
        name="name"
        value={name}
        required
        description="The name of this custom format"
        placeholder="Enter custom format name"
        on:input={(e) => update('name', e.detail)}
      />

      <MarkdownInput
        id="description"
        name="description"
        label="Description"
        description="Add any notes or details about this custom format's purpose and configuration."
        value={description}
        onchange={(v) => update('description', v)}
      />

      <div class="space-y-2">
        <div class="block text-sm font-medium text-neutral-900 dark:text-neutral-100">Tags</div>
        <p class="text-xs text-neutral-600 dark:text-neutral-400">
          Add tags to organize and categorize this custom format.
        </p>
        <TagInput {tags} onchange={(newTags) => update('tags', newTags)} />
      </div>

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
  </EntityFormShell>
</ComplexityTierProvider>
