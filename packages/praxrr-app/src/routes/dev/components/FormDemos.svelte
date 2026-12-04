<script lang="ts">
  import FormInput from '$ui/form/FormInput.svelte';
  import NumberInput from '$ui/form/NumberInput.svelte';
  import IconCheckbox from '$ui/form/IconCheckbox.svelte';
  import TagInput from '$ui/form/TagInput.svelte';
  import SearchDropdown from '$ui/form/SearchDropdown.svelte';
  import MarkdownInput from '$ui/form/MarkdownInput.svelte';
  import RangeScale from '$ui/form/RangeScale.svelte';
  import type { Marker } from '$ui/form/RangeScale.svelte';
  import KeyValueList from '$ui/form/KeyValueList.svelte';
  import ComponentCard from './ComponentCard.svelte';
  import { Check, Star } from 'lucide-svelte';

  export let visibleIds: Set<string>;

  let demoFormText = '';
  let demoFormPassword = '';
  let demoFormTextarea = '';
  let demoNumber: number | undefined = 50;
  let demoNumberCompact: number | undefined = 10;
  let demoTags = ['radarr', 'sonarr', '1080p'];
  const demoAutoOptions = [
    { value: 'radarr', label: 'Radarr' },
    { value: 'sonarr', label: 'Sonarr' },
    { value: 'whisparr', label: 'Whisparr' },
    { value: 'prowlarr', label: 'Prowlarr' },
    { value: 'lidarr', label: 'Lidarr' },
    { value: 'readarr', label: 'Readarr' },
  ];
  let demoSearchDropdownValue: string | null = null;
  let demoKV: Record<string, string> = { API_KEY: 'abc123', BASE_URL: 'https://example.com' };
  let demoKVVersion: Record<string, string> = { minimum: '2.0.0', current: '3.1.0' };
  let demoRangeMarkers: Marker[] = [
    { id: 'min', label: 'Min', color: 'blue', value: 20 },
    { id: 'preferred', label: 'Preferred', color: 'accent', value: 50 },
    { id: 'max', label: 'Max', color: 'red', value: 80 },
  ];
  let demoRangeSingle: Marker[] = [{ id: 'threshold', label: 'Threshold', color: 'green', value: 60 }];
  let demoMarkdown = '**Bold** and *italic* text.\n\n- List item\n- Another item\n\n`inline code`';
  let demoMarkdownSingle = 'A single-line **markdown** input';
  let checkedAccent = true;
  let checkedBlue = true;
  let checkedGreen = true;
  let checkedRed = true;
  let checkedNeutral = true;
  let checkedOutline = true;
  let unchecked = false;
  let checkedSquare = true;
  let checkedCircle = true;
</script>

<!-- FormInput -->
{#if visibleIds.has('form-input')}
  <ComponentCard
    name="FormInput"
    paths={['form/FormInput']}
    description="Labeled field wrapper supporting text, textarea, password (with visibility toggle), readonly, required, mono font, and sizing variants (sm/md/lg)."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Size variants</p>
      <div class="grid gap-3 md:grid-cols-3">
        <FormInput label="Small" size="sm" placeholder="Small input" bind:value={demoFormText} />
        <FormInput label="Medium" size="md" placeholder="Medium input" bind:value={demoFormText} />
        <FormInput label="Large" size="lg" placeholder="Large input" bind:value={demoFormText} />
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Text + textarea</p>
      <div class="grid gap-3 md:grid-cols-2">
        <FormInput label="Text" placeholder="Enter text..." bind:value={demoFormText} />
        <FormInput label="Textarea" textarea placeholder="Multi-line input..." bind:value={demoFormTextarea} />
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Password (toggle visibility)</p>
      <div class="max-w-sm">
        <FormInput label="Password" private_ placeholder="Enter password..." bind:value={demoFormPassword} />
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Readonly + required + mono</p>
      <div class="grid gap-3 md:grid-cols-3">
        <FormInput label="Readonly" value="Cannot edit" readonly />
        <FormInput label="Required" placeholder="Required field" required />
        <FormInput label="Mono" value="font-mono text" mono />
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- NumberInput -->
{#if visibleIds.has('number-input')}
  <ComponentCard
    name="NumberInput"
    paths={['form/NumberInput']}
    description="Numeric input with custom increment/decrement stepper buttons. Supports min/max/step constraints, compact sizing, responsive auto-compact, mono/sans font, and disabled state. Hides steppers on mobile when responsive."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Default + compact</p>
      <div class="flex flex-wrap items-center gap-3">
        <div class="w-32">
          <NumberInput name="demo-num" bind:value={demoNumber} min={0} max={100} placeholder="0–100" />
        </div>
        <div class="w-24">
          <NumberInput
            name="demo-num-compact"
            bind:value={demoNumberCompact}
            min={0}
            max={99}
            compact
            placeholder="0–99"
          />
        </div>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Mono font + disabled</p>
      <div class="flex flex-wrap items-center gap-3">
        <div class="w-32">
          <NumberInput name="demo-num-mono" value={42} font="mono" />
        </div>
        <div class="w-32">
          <NumberInput name="demo-num-disabled" value={0} disabled />
        </div>
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- IconCheckbox -->
{#if visibleIds.has('icon-checkbox')}
  <ComponentCard
    name="IconCheckbox"
    paths={['form/IconCheckbox']}
    description="Icon-based checkbox toggle with five named colors (accent, blue, green, red, neutral) plus hex color support. Two variants (filled/outline), three shapes (rounded, square, circle). Interactive checkboxes require a label for their accessible name; use decorative only inside an already named interactive control."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Colors (filled)</p>
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex items-center gap-1.5">
          <IconCheckbox label="Accent" icon={Check} color="accent" bind:checked={checkedAccent} />
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Accent</span>
        </div>
        <div class="flex items-center gap-1.5">
          <IconCheckbox label="Blue" icon={Check} color="blue" bind:checked={checkedBlue} />
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Blue</span>
        </div>
        <div class="flex items-center gap-1.5">
          <IconCheckbox label="Green" icon={Check} color="green" bind:checked={checkedGreen} />
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Green</span>
        </div>
        <div class="flex items-center gap-1.5">
          <IconCheckbox label="Red" icon={Check} color="red" bind:checked={checkedRed} />
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Red</span>
        </div>
        <div class="flex items-center gap-1.5">
          <IconCheckbox label="Neutral" icon={Check} color="neutral" bind:checked={checkedNeutral} />
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Neutral</span>
        </div>
        <div class="flex items-center gap-1.5">
          <IconCheckbox label="Hex" icon={Star} color="#FFC230" checked />
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Hex</span>
        </div>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Outline variant</p>
      <div class="flex flex-wrap items-center gap-3">
        <IconCheckbox
          label="Accent outline"
          icon={Check}
          color="accent"
          variant="outline"
          bind:checked={checkedOutline}
        />
        <IconCheckbox label="Green outline" icon={Check} color="green" variant="outline" checked />
        <IconCheckbox label="Red outline" icon={Check} color="red" variant="outline" checked />
        <IconCheckbox label="Blue outline" icon={Check} color="blue" variant="outline" checked />
        <IconCheckbox label="Neutral outline" icon={Check} color="neutral" variant="outline" checked />
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Shapes + unchecked + disabled</p>
      <div class="flex flex-wrap items-center gap-3">
        <div class="flex items-center gap-1.5">
          <IconCheckbox label="Rounded" icon={Check} shape="rounded" bind:checked={checkedSquare} />
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Rounded</span>
        </div>
        <div class="flex items-center gap-1.5">
          <IconCheckbox label="Square" icon={Check} shape="square" bind:checked={checkedSquare} />
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Square</span>
        </div>
        <div class="flex items-center gap-1.5">
          <IconCheckbox label="Circle" icon={Check} shape="circle" bind:checked={checkedCircle} />
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Circle</span>
        </div>
        <div class="flex items-center gap-1.5">
          <IconCheckbox label="Unchecked" icon={Check} bind:checked={unchecked} />
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Unchecked</span>
        </div>
        <div class="flex items-center gap-1.5">
          <IconCheckbox label="Disabled" icon={Check} checked disabled />
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Disabled</span>
        </div>
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- TagInput -->
{#if visibleIds.has('tag-input')}
  <ComponentCard
    name="TagInput"
    paths={['form/TagInput']}
    description="Tag entry field with accent Badge chips. Type and press Enter to add, click X or Backspace to remove. Duplicate detection with alert toast. Tags render as Badge components inside a styled input container."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">
        Interactive (try adding/removing)
      </p>
      <div class="max-w-lg">
        <TagInput bind:tags={demoTags} placeholder="Add a tag..." />
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- SearchDropdown -->
{#if visibleIds.has('search-dropdown')}
  <ComponentCard
    name="SearchDropdown"
    paths={['form/SearchDropdown']}
    description="Single-select searchable input styled like FormInput. Filters options as you type, shows a clear button when selected, supports label/description, sizes, disabled state, and custom item slot."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Default + disabled</p>
      <div class="flex flex-wrap items-start gap-4">
        <div class="w-56">
          <SearchDropdown
            options={demoAutoOptions}
            bind:value={demoSearchDropdownValue}
            placeholder="Search arrs..."
            on:change={(e) => (demoSearchDropdownValue = e.detail)}
          />
        </div>
        <div class="w-56">
          <SearchDropdown options={demoAutoOptions} placeholder="Disabled" disabled />
        </div>
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- MarkdownInput -->
{#if visibleIds.has('markdown-input')}
  <ComponentCard
    name="MarkdownInput"
    paths={['form/MarkdownInput']}
    description="Markdown-enabled textarea or single-line input with formatting toolbar (bold, italic, code, link, lists) and live preview toggle. Supports Ctrl+B/I shortcuts, label, description, required, and disabled states."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Multiline with toolbar</p>
      <MarkdownInput
        label="Description"
        description="Supports **markdown** formatting"
        placeholder="Write something..."
        bind:value={demoMarkdown}
        rows={4}
      />
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Single-line</p>
      <MarkdownInput
        label="Title"
        placeholder="Single-line markdown..."
        bind:value={demoMarkdownSingle}
        multiline={false}
      />
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Disabled</p>
      <MarkdownInput label="Locked" value="Cannot edit this" disabled rows={2} />
    </div>
  </ComponentCard>
{/if}

<!-- RangeScale -->
{#if visibleIds.has('range-scale')}
  <ComponentCard
    name="RangeScale"
    paths={['form/RangeScale']}
    description="Draggable range slider with multiple color-coded markers and badge labels. Supports 7 marker colors (accent, blue, green, orange, red, purple, neutral), horizontal/vertical orientation, step snapping, min separation between markers, unit suffixes, and unlimited value display."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">
        Multiple markers (drag to adjust)
      </p>
      <div class="px-4 py-8">
        <RangeScale min={0} max={100} step={5} bind:markers={demoRangeMarkers} unit="%" />
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Single marker</p>
      <div class="px-4 py-8">
        <RangeScale min={0} max={100} step={1} bind:markers={demoRangeSingle} />
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- KeyValueList -->
{#if visibleIds.has('key-value-list')}
  <ComponentCard
    name="KeyValueList"
    paths={['form/KeyValueList']}
    description="Dynamic key-value pair editor with add/remove. Supports text and version value types (version uses NumberInput steppers for major.minor.patch). Responsive layout: stacked cards on mobile, grid on desktop. Supports locked first entry, custom labels, and add-disabled state."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Text mode</p>
      <KeyValueList
        bind:value={demoKV}
        label="Environment Variables"
        description="Add key-value pairs"
        keyPlaceholder="Variable name"
        valuePlaceholder="Value"
      />
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Version mode</p>
      <KeyValueList
        bind:value={demoKVVersion}
        label="Version Constraints"
        valueType="version"
        keyPlaceholder="Constraint name"
      />
    </div>
  </ComponentCard>
{/if}
