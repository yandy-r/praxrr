<script lang="ts">
  import ActionsBar from '#ui/actions/ActionsBar.svelte';
  import ActionButton from '#ui/actions/ActionButton.svelte';
  import SearchAction from '#ui/actions/SearchAction.svelte';
  import ViewToggle from '#ui/actions/ViewToggle.svelte';
  import Dropdown from '#ui/dropdown/Dropdown.svelte';
  import DropdownItem from '#ui/dropdown/DropdownItem.svelte';
  import DropdownSelect from '#ui/dropdown/DropdownSelect.svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import Button from '#ui/button/Button.svelte';
  import StickyCard from '#ui/card/StickyCard.svelte';
  import Card from '#ui/card/Card.svelte';
  import CardGrid from '#ui/card/CardGrid.svelte';
  import Score from '#ui/arr/Score.svelte';
  import CustomFormatBadge from '#ui/arr/CustomFormatBadge.svelte';
  import FormInput from '#ui/form/FormInput.svelte';
  import { createSearchStore } from '#lib/client/stores/search.ts';
  import ComponentCard from './ComponentCard.svelte';
  import { Plus, Info, Trash2, FileText, Filter, Settings } from 'lucide-svelte';
  import type { ViewMode } from '#lib/client/stores/dataPage.ts';

  export let visibleIds: Set<string>;

  const demoSearch = createSearchStore();
  let demoView: ViewMode = 'table';
  let demoPopupName = '';
  let demoPopupSaved = '';
  let demoSelectValue = 'radarr';
  const demoSelectOptions = [
    { value: 'radarr', label: 'Radarr' },
    { value: 'sonarr', label: 'Sonarr' },
    { value: 'whisparr', label: 'Whisparr' },
  ];
</script>

<!-- Actions -->
{#if visibleIds.has('actions')}
  <ComponentCard
    name="Actions"
    paths={['actions/ActionsBar', 'actions/ActionButton', 'actions/SearchAction', 'actions/ViewToggle']}
    description="ActionsBar groups action items with collapsed borders and auto-rounding. ActionButton provides icon buttons with optional hover dropdowns. SearchAction is a search input with responsive mobile modal. ViewToggle switches between card/table views."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">
        Full bar (search + buttons + view toggle)
      </p>
      <ActionsBar>
        <SearchAction searchStore={demoSearch} placeholder="Search..." responsive />
        <ActionButton icon={Plus} label="Add" />
        <ActionButton icon={Filter} label="Filter options" hasDropdown={true} dropdownPosition="right">
          <svelte:fragment slot="dropdown">
            <Dropdown position="right" label="Filter options">
              <DropdownItem icon={FileText} label="Option A" />
              <DropdownItem icon={FileText} label="Option B" />
            </Dropdown>
          </svelte:fragment>
        </ActionButton>
        <ActionButton icon={Info} label="Info" />
        <ViewToggle bind:value={demoView} />
      </ActionsBar>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">
        Search only (single item rounding)
      </p>
      <ActionsBar>
        <SearchAction searchStore={demoSearch} placeholder="Search items..." responsive />
      </ActionsBar>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Buttons only</p>
      <ActionsBar className="md:justify-start">
        <ActionButton icon={Plus} label="Add" />
        <ActionButton icon={Trash2} variant="danger" label="Delete" />
        <ActionButton icon={Info} label="Info" />
      </ActionsBar>
    </div>
  </ComponentCard>
{/if}

<!-- Arr -->
{#if visibleIds.has('arr')}
  <ComponentCard
    name="Arr"
    paths={['arr/Score', 'arr/CustomFormatBadge']}
    description="Score displays a numeric value with sign and color coding (positive green, negative red, zero neutral). CustomFormatBadge shows a CF name with its score as a pill."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Score variants</p>
      <div class="flex flex-wrap items-center gap-4">
        <div class="flex items-center gap-2">
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Positive:</span>
          <Score score={150} />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Negative:</span>
          <Score score={-50} />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Zero:</span>
          <Score score={0} />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Null:</span>
          <Score score={null} />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Uncolored:</span>
          <Score score={75} colored={false} />
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-neutral-500 dark:text-neutral-400">Small:</span>
          <Score score={42} size="sm" />
        </div>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Custom Format Badges</p>
      <div class="flex flex-wrap items-center gap-2">
        <CustomFormatBadge name="Remux" score={150} />
        <CustomFormatBadge name="BR-DISK" score={-10000} />
        <CustomFormatBadge name="x264" score={0} />
        <CustomFormatBadge name="DV HDR10+" score={50} />
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- Badge -->
{#if visibleIds.has('badge')}
  <ComponentCard
    name="Badge"
    paths={['badge/Badge']}
    description="Status/label pill with six color variants, two sizes, optional icon, and mono font option."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Variants</p>
      <div class="flex flex-wrap items-center gap-2">
        <Badge variant="accent">Accent</Badge>
        <Badge variant="neutral">Neutral</Badge>
        <Badge variant="success">Success</Badge>
        <Badge variant="warning">Warning</Badge>
        <Badge variant="danger">Danger</Badge>
        <Badge variant="info">Info</Badge>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Sizes</p>
      <div class="flex flex-wrap items-center gap-2">
        <Badge variant="accent" size="sm">Small</Badge>
        <Badge variant="accent" size="md">Medium</Badge>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Mono + icon</p>
      <div class="flex flex-wrap items-center gap-2">
        <Badge variant="neutral" mono>v2.0.0</Badge>
        <Badge variant="success" icon={Info}>With icon</Badge>
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- Button -->
{#if visibleIds.has('button')}
  <ComponentCard
    name="Button"
    paths={['button/Button']}
    description="Multi-variant button with primary, secondary, danger, and ghost styles. Supports three sizes, icons (left/right), responsive sizing, full-width, hide-text-on-mobile, and renders as an anchor when href is provided."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Variants</p>
      <div class="flex flex-wrap items-center gap-2">
        <Button text="Primary" variant="primary" />
        <Button text="Secondary" variant="secondary" />
        <Button text="Danger" variant="danger" />
        <Button text="Ghost" variant="ghost" />
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Sizes</p>
      <div class="flex flex-wrap items-center gap-2">
        <Button text="Extra Small" variant="primary" size="xs" />
        <Button text="Small" variant="primary" size="sm" />
        <Button text="Medium" variant="primary" size="md" />
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">With icons</p>
      <div class="flex flex-wrap items-center gap-2">
        <Button text="Add" variant="primary" icon={Plus} />
        <Button text="Delete" variant="danger" icon={Trash2} />
        <Button text="Info" variant="ghost" icon={Info} />
        <Button text="Next" variant="secondary" icon={Filter} iconPosition="right" />
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Disabled</p>
      <div class="flex flex-wrap items-center gap-2">
        <Button text="Primary" variant="primary" disabled />
        <Button text="Secondary" variant="secondary" disabled />
        <Button text="Danger" variant="danger" disabled />
        <Button text="Ghost" variant="ghost" disabled />
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- Card -->
{#if visibleIds.has('card')}
  <ComponentCard
    name="Card"
    paths={['card/Card', 'card/StickyCard']}
    description="Card is a structural container with optional header/body/footer slots separated by dividers. Supports padding sizes, hoverable state, click handler, and link mode (renders as anchor). StickyCard is a separate sticky header/footer bar with left/right slots."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Header + body + footer</p>
      <div class="max-w-sm">
        <Card>
          <svelte:fragment slot="header">
            <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">HD-1080p</h3>
          </svelte:fragment>
          <p class="text-sm text-neutral-600 dark:text-neutral-400">
            A quality profile for 1080p content with remux preferences and HDR scoring.
          </p>
          <svelte:fragment slot="footer">
            <div class="flex items-center justify-between">
              <Badge variant="success" size="sm">Active</Badge>
              <Button text="Edit" variant="ghost" size="xs" icon={Settings} />
            </div>
          </svelte:fragment>
        </Card>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Body only (minimal)</p>
      <div class="max-w-sm">
        <Card>
          <p class="text-sm text-neutral-600 dark:text-neutral-400">
            A simple body-only card with no header or footer.
          </p>
        </Card>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Hoverable + clickable</p>
      <div class="max-w-sm">
        <Card hoverable onclick={() => {}}>
          <svelte:fragment slot="header">
            <!-- span (not h3): a clickable Card renders a <button>, and headings inside buttons are invalid HTML -->
            <span class="block text-sm font-semibold text-neutral-900 dark:text-neutral-100">Clickable Card</span>
          </svelte:fragment>
          <p class="text-sm text-neutral-600 dark:text-neutral-400">
            Hover and click this card. Shows cursor and bg transition.
          </p>
        </Card>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Padding variants</p>
      <div class="grid gap-3 md:grid-cols-4">
        <Card padding="none">
          <div class="p-2 text-xs text-neutral-500 dark:text-neutral-400">none</div>
        </Card>
        <Card padding="sm">
          <p class="text-xs text-neutral-500 dark:text-neutral-400">sm</p>
        </Card>
        <Card padding="md">
          <p class="text-xs text-neutral-500 dark:text-neutral-400">md</p>
        </Card>
        <Card padding="lg">
          <p class="text-xs text-neutral-500 dark:text-neutral-400">lg</p>
        </Card>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">StickyCard (scroll to see)</p>
      <div
        class="relative h-48 overflow-x-hidden overflow-y-auto rounded-lg border border-neutral-200 dark:border-neutral-700"
      >
        <StickyCard position="top" variant="default">
          <svelte:fragment slot="left">
            <h1 class="text-neutral-900 dark:text-neutral-100">Page Title</h1>
            <p class="text-neutral-500 dark:text-neutral-400">Subtitle text</p>
          </svelte:fragment>
          <svelte:fragment slot="right">
            <Button text="Save" variant="primary" size="xs" />
            <Button text="Cancel" variant="ghost" size="xs" />
          </svelte:fragment>
        </StickyCard>
        <div class="p-4 pt-20">
          <div class="space-y-2">
            {#each Array(15) as _}<p class="text-sm text-neutral-400">Scroll content...</p>{/each}
          </div>
        </div>
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- CardGrid -->
{#if visibleIds.has('card-grid')}
  <ComponentCard
    name="CardGrid"
    paths={['card/CardGrid']}
    description="Responsive grid container for Card components. Automatically adjusts columns by breakpoint: 1 on mobile, scaling up to the configured max. Supports 1–4 columns and three gap sizes. Uses CSS Grid so cards in the same row share equal height."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">
        3 columns (resize browser to see responsive)
      </p>
      <CardGrid columns={3}>
        <Card>
          <svelte:fragment slot="header">
            <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Remux</h3>
          </svelte:fragment>
          <p class="text-sm text-neutral-600 dark:text-neutral-400">
            Full disc remux with lossless audio. This card has more text to demonstrate equal row heights across the
            grid.
          </p>
          <svelte:fragment slot="footer">
            <Badge variant="success" size="sm">+150</Badge>
          </svelte:fragment>
        </Card>
        <Card>
          <svelte:fragment slot="header">
            <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">BR-DISK</h3>
          </svelte:fragment>
          <p class="text-sm text-neutral-600 dark:text-neutral-400">Raw disc image. Blocked.</p>
          <svelte:fragment slot="footer">
            <Badge variant="danger" size="sm">-10000</Badge>
          </svelte:fragment>
        </Card>
        <Card>
          <svelte:fragment slot="header">
            <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">x264</h3>
          </svelte:fragment>
          <p class="text-sm text-neutral-600 dark:text-neutral-400">H.264 encode.</p>
          <svelte:fragment slot="footer">
            <Badge variant="neutral" size="sm">0</Badge>
          </svelte:fragment>
        </Card>
      </CardGrid>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">2 columns, small gap</p>
      <CardGrid columns={2} gap="sm">
        <Card padding="sm">
          <p class="text-sm text-neutral-600 dark:text-neutral-400">Left card</p>
        </Card>
        <Card padding="sm">
          <p class="text-sm text-neutral-600 dark:text-neutral-400">Right card</p>
        </Card>
      </CardGrid>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">4 columns, large gap</p>
      <CardGrid columns={4} gap="lg">
        {#each ['A', 'B', 'C', 'D'] as label}
          <Card hoverable onclick={() => {}}>
            <p class="text-center text-sm font-medium text-neutral-700 dark:text-neutral-300">{label}</p>
          </Card>
        {/each}
      </CardGrid>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">
        Flush (cards match page background)
      </p>
      <CardGrid columns={3} flush>
        {#each ['Flush A', 'Flush B', 'Flush C'] as label}
          <Card>
            <p class="text-center text-sm font-medium text-neutral-700 dark:text-neutral-300">{label}</p>
          </Card>
        {/each}
      </CardGrid>
    </div>
  </ComponentCard>
{/if}

<!-- Dropdown -->
{#if visibleIds.has('dropdown')}
  <ComponentCard
    name="Dropdown"
    paths={['dropdown/Dropdown', 'dropdown/DropdownItem', 'dropdown/DropdownSelect', 'dropdown/CustomGroupManager']}
    description="Dropdown is a positioned menu container. DropdownItem is a selectable row with optional icon, danger, and selected states. DropdownSelect composes Button + Dropdown into a select widget. CustomGroupManager is a specialized tag grouping form."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">
        Dropdown + DropdownItem (hover or click/Enter to open)
      </p>
      <ActionsBar className="md:justify-start">
        <ActionButton icon={Filter} label="Dropdown examples" hasDropdown={true} dropdownPosition="left">
          <svelte:fragment slot="dropdown">
            <Dropdown position="left" label="Dropdown examples">
              <DropdownItem icon={FileText} label="Normal item" />
              <DropdownItem icon={Info} label="Selected item" selected />
              <DropdownItem icon={Trash2} label="Danger item" danger />
              <DropdownItem icon={Plus} label="Disabled item" disabled />
            </Dropdown>
          </svelte:fragment>
        </ActionButton>
        <ActionButton
          icon={Settings}
          label="Dialog popup example"
          hasDropdown={true}
          popupRole="dialog"
          dropdownPosition="left"
        >
          <svelte:fragment slot="dropdown">
            <Dropdown position="left" role="dialog" label="Dialog popup example" minWidth="14rem">
              <form class="space-y-2 p-3" on:submit|preventDefault={() => (demoPopupSaved = demoPopupName)}>
                <FormInput label="Profile name" name="demo-popup-name" bind:value={demoPopupName} />
                <Button type="submit" text="Save" size="sm" />
                {#if demoPopupSaved}
                  <p class="text-xs text-neutral-600 dark:text-neutral-400">Saved: {demoPopupSaved}</p>
                {/if}
              </form>
            </Dropdown>
          </svelte:fragment>
        </ActionButton>
      </ActionsBar>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">DropdownSelect</p>
      <div class="flex flex-wrap items-center gap-4">
        <DropdownSelect label="Arr type" bind:value={demoSelectValue} options={demoSelectOptions} position="left" />
        <DropdownSelect bind:value={demoSelectValue} options={demoSelectOptions} position="left" compact />
        <DropdownSelect bind:value={demoSelectValue} options={demoSelectOptions} position="left" disabled />
      </div>
    </div>
  </ComponentCard>
{/if}
