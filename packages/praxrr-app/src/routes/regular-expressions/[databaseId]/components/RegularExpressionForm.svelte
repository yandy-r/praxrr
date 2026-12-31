<script lang="ts">
  import EntityFormShell from '#ui/form/EntityFormShell.svelte';
  import TagInput from '#ui/form/TagInput.svelte';
  import MarkdownInput from '#ui/form/MarkdownInput.svelte';
  import FormInput from '#ui/form/FormInput.svelte';
  import RegexPatternField from './RegexPatternField.svelte';
  import DisclosureSection from '#ui/form/DisclosureSection.svelte';
  import { REGEX_METADATA } from '#shared/disclosure/sectionKeys.ts';
  import { current, initEdit, initCreate, update } from '#lib/client/stores/dirty.ts';
  import DependencyImpact from '#ui/graph/DependencyImpact.svelte';
  import { formatCascadeSummary } from '#ui/graph/cascadeSummary.ts';
  import type { components } from '#api/v1.d.ts';

  // Form data shape
  interface RegularExpressionFormData {
    name: string;
    tags: string[];
    pattern: string;
    description: string;
    regex101Id: string;
    [key: string]: unknown;
  }

  // Props
  export let mode: 'create' | 'edit';
  export let databaseName: string;
  export let canWriteToBase: boolean = false;
  export let actionUrl: string = '';
  export let initialData: RegularExpressionFormData;
  // Eager reverse-dependency impact (custom formats using this regex); passed explicitly
  // because this form does not import the page store.
  export let impact: components['schemas']['GraphImpactResponse'] | null = null;

  // Event handlers
  export let onCancel: () => void;

  const defaults: RegularExpressionFormData = {
    name: '',
    tags: [],
    pattern: '',
    description: '',
    regex101Id: '',
  };

  if (mode === 'create') {
    initCreate(initialData ?? defaults);
  } else {
    initEdit(initialData);
  }

  // Typed accessor for current form data
  $: formData = $current as RegularExpressionFormData;

  // Display text based on mode
  $: title = mode === 'create' ? 'New Regular Expression' : 'Edit Regular Expression';
  $: description_ =
    mode === 'create' ? `Create a new regular expression for ${databaseName}` : `Update regular expression settings`;

  $: isValid = formData.name.trim() !== '' && formData.pattern.trim() !== '';

  $: deleteMessage =
    `Are you sure you want to delete "${formData.name}"? This action cannot be undone.` +
    (impact && impact.hasDownstream
      ? ` ${formatCascadeSummary(impact, { verb: 'Deleting', entityLabel: 'this regular expression', effect: 'removes it from those conditions' })}`
      : '');
</script>

<EntityFormShell
  {mode}
  {title}
  description={description_}
  {canWriteToBase}
  {actionUrl}
  {isValid}
  {onCancel}
  saveSuccessMessage={mode === 'create' ? 'Regular expression created!' : 'Regular expression updated!'}
  deleteSuccessMessage="Regular expression deleted"
  deleteModalHeader="Delete Regular Expression"
  deleteModalMessage={deleteMessage}
>
  <svelte:fragment slot="hidden-fields">
    <input type="hidden" name="tags" value={JSON.stringify(formData.tags)} />
    <!-- Keep description in the payload even when the advanced slot is collapsed -->
    <input type="hidden" name="description" value={formData.description} />
  </svelte:fragment>

  <div class="space-y-6 pb-12">
    <DisclosureSection
      sectionKey={REGEX_METADATA}
      sectionTitle="Pattern Metadata"
      sectionHint="Tags, description, and additional pattern details."
    >
      <FormInput
        label="Name"
        name="name"
        required
        value={formData.name}
        placeholder="e.g., Release Group - SPARKS"
        on:input={(e) => update('name', e.detail)}
      />

      <RegexPatternField
        pattern={formData.pattern}
        regex101Id={formData.regex101Id}
        onPatternChange={(v) => update('pattern', v)}
        onRegex101IdChange={(v) => update('regex101Id', v)}
      />

      <svelte:fragment slot="advanced">
        <div>
          <div class="block text-sm font-medium text-neutral-700 dark:text-neutral-300">Tags</div>
          <p class="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Categorize this pattern for easier filtering
          </p>
          <div class="mt-2">
            <TagInput tags={formData.tags} onchange={(newTags) => update('tags', newTags)} placeholder="Add tags..." />
          </div>
        </div>

        <div>
          <!-- name omitted: the hidden input above always carries this value -->
          <MarkdownInput
            id="description"
            label="Description"
            description="Describe what this pattern matches"
            value={formData.description}
            onchange={(v) => update('description', v)}
            rows={3}
            placeholder="What does this pattern match?"
          />
        </div>
      </svelte:fragment>
    </DisclosureSection>
  </div>

  <svelte:fragment slot="after-form">
    {#if mode === 'edit'}
      <div class="md:px-4">
        <DependencyImpact {impact} heading="Used by custom formats" />
      </div>
    {/if}
  </svelte:fragment>
</EntityFormShell>
