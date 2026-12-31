<script lang="ts">
  import { onMount } from 'svelte';
  import { X } from 'lucide-svelte';
  import EntityFormShell from '#ui/form/EntityFormShell.svelte';
  import FormInput from '#ui/form/FormInput.svelte';
  import MarkdownInput from '#ui/form/MarkdownInput.svelte';
  import Toggle from '#ui/toggle/Toggle.svelte';
  import { initEdit, initCreate, update, clear } from '#lib/client/stores/dirty.ts';

  // Props
  export let mode: 'create' | 'edit';
  export let formatName: string;
  export let canWriteToBase: boolean = false;
  export let actionUrl: string = '';
  export let initialData: {
    title: string;
    type: 'movie' | 'series';
    shouldMatch: boolean;
    description: string;
  };

  // Event handlers
  export let onCancel: () => void;

  // Local form state
  let title = initialData.title;
  let type = initialData.type;
  let shouldMatch = initialData.shouldMatch;
  let description = initialData.description;
  const originalTitle = initialData.title;
  const originalType = initialData.type;

  onMount(() => {
    const formData = { title, type, shouldMatch, description };
    if (mode === 'create') {
      initCreate(formData);
    } else {
      initEdit(formData);
    }
    return () => clear();
  });

  $: update('title', title);
  $: update('type', type);
  $: update('shouldMatch', shouldMatch);
  $: update('description', description);

  // Display text based on mode
  $: pageTitle = mode === 'create' ? 'New Test Case' : 'Edit Test Case';
  $: pageDescription = mode === 'create' ? `Add a test case for ${formatName}` : `Update test case settings`;

  $: isValid = title.trim() !== '';

  // Options
  const typeOptions = [
    { value: 'movie' as const, label: 'Movie', description: 'Parse as a movie release' },
    { value: 'series' as const, label: 'Series', description: 'Parse as a TV series release' },
  ];

  const matchOptions = [
    {
      value: true,
      label: 'Should Match',
      description: 'This title should match the custom format',
    },
    {
      value: false,
      label: 'Should NOT Match',
      description: 'This title should not match the custom format',
    },
  ];
</script>

<EntityFormShell
  {mode}
  title={pageTitle}
  description={pageDescription}
  {canWriteToBase}
  {actionUrl}
  {isValid}
  {onCancel}
  cancelIcon={X}
  confirmDelete={false}
  saveRedirectReset="clear"
  saveSuccessMessage={mode === 'create' ? 'Test case created!' : 'Test case updated!'}
  deleteSuccessMessage="Test case deleted"
  wrapperClass="mt-6 space-y-6"
  formClass=""
>
  <svelte:fragment slot="hidden-fields">
    <input type="hidden" name="type" value={type} />
    <input type="hidden" name="shouldMatch" value={shouldMatch ? '1' : '0'} />
    <input type="hidden" name="formatName" value={formatName} />
    <input type="hidden" name="description" value={description} />
    <input type="hidden" name="currentTitle" value={originalTitle} />
    <input type="hidden" name="currentType" value={originalType} />
  </svelte:fragment>

  <svelte:fragment slot="delete-fields">
    <input type="hidden" name="formatName" value={formatName} />
    <input type="hidden" name="testTitle" value={originalTitle} />
    <input type="hidden" name="testType" value={originalType} />
  </svelte:fragment>

  <div class="rounded-lg border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
    <div class="space-y-6 p-4">
      <FormInput
        label="Release Title"
        name="title"
        bind:value={title}
        required
        mono
        placeholder="e.g., Movie.Name.2024.1080p.BluRay.x264-GROUP"
      />

      <div>
        <div class="mb-3 block text-sm font-medium text-neutral-700 dark:text-neutral-300">Media Type</div>
        <div class="grid gap-2 sm:grid-cols-2">
          {#each typeOptions as option}
            <div class="space-y-1">
              <Toggle
                checked={type === option.value}
                label={option.label}
                ariaLabel={`Set media type to ${option.label}`}
                on:change={() => (type = option.value)}
              />
              <p class="px-1 text-xs text-neutral-500 dark:text-neutral-400">
                {option.description}
              </p>
            </div>
          {/each}
        </div>
      </div>

      <div>
        <div class="mb-3 block text-sm font-medium text-neutral-700 dark:text-neutral-300">Expected Result</div>
        <div class="grid gap-2 sm:grid-cols-2">
          {#each matchOptions as option}
            <div class="space-y-1">
              <Toggle
                checked={shouldMatch === option.value}
                label={option.label}
                ariaLabel={option.label}
                color={option.value ? 'green' : 'red'}
                on:change={() => (shouldMatch = option.value)}
              />
              <p class="px-1 text-xs text-neutral-500 dark:text-neutral-400">
                {option.description}
              </p>
            </div>
          {/each}
        </div>
      </div>

      <MarkdownInput
        label="Description"
        placeholder="Why this test exists or what edge case it covers"
        value={description}
        onchange={(v) => (description = v)}
        rows={2}
      />
    </div>
  </div>
</EntityFormShell>
