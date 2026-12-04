<script lang="ts">
  import Label from '$ui/label/Label.svelte';
  import Button from '$ui/button/Button.svelte';
  import CodeBlock from '$ui/meta/CodeBlock.svelte';
  import JsonView from '$ui/meta/JsonView.svelte';
  import Modal from '$ui/modal/Modal.svelte';
  import InfoModal from '$ui/modal/InfoModal.svelte';
  import Tabs from '$ui/navigation/tabs/Tabs.svelte';
  import Toggle from '$ui/toggle/Toggle.svelte';
  import Table from '$ui/table/Table.svelte';
  import ExpandableTable from '$ui/table/ExpandableTable.svelte';
  import ReorderableList from '$ui/table/ReorderableList.svelte';
  import TableActionButton from '$ui/table/TableActionButton.svelte';
  import ComponentCard from './ComponentCard.svelte';
  import { Info, Trash2, FileText, Settings } from 'lucide-svelte';

  export let visibleIds: Set<string>;

  let demoModalOpen = false;
  let demoModalDanger = false;
  let demoInfoModalOpen = false;
  const demoTableData = [
    { id: 1, name: 'HD-1080p', score: 150, status: 'Active' },
    { id: 2, name: 'Ultra-HD', score: 200, status: 'Active' },
    { id: 3, name: 'SD', score: -50, status: 'Disabled' },
  ];
  const demoTableColumns = [
    { key: 'name', header: 'Name', sortable: true },
    { key: 'score', header: 'Score', sortable: true, align: 'right' as const },
    { key: 'status', header: 'Status' },
  ];
  let demoReorderItems = [
    { id: 'a', label: 'First item' },
    { id: 'b', label: 'Second item' },
    { id: 'c', label: 'Third item' },
  ];
  let demoToggleAccent = true;
  let demoToggleGreen = true;
  let demoToggleRed = false;
  let demoToggleAmber = false;
</script>

<!-- Label -->
{#if visibleIds.has('label')}
  <ComponentCard
    name="Label"
    paths={['label/Label']}
    description="Inline label/tag pill with eight color variants (default, secondary, destructive, outline, ghost, success, warning, info), three sizes, three border-radius options, optional mono font, and optional href (renders as anchor)."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Variants</p>
      <div class="flex flex-wrap items-center gap-2">
        <Label variant="default">Default</Label>
        <Label variant="secondary">Secondary</Label>
        <Label variant="destructive">Destructive</Label>
        <Label variant="outline">Outline</Label>
        <Label variant="ghost">Ghost</Label>
        <Label variant="success">Success</Label>
        <Label variant="warning">Warning</Label>
        <Label variant="info">Info</Label>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Sizes</p>
      <div class="flex flex-wrap items-center gap-2">
        <Label size="sm">Small</Label>
        <Label size="md">Medium</Label>
        <Label size="lg">Large</Label>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Rounded</p>
      <div class="flex flex-wrap items-center gap-2">
        <Label rounded="sm">Rounded SM</Label>
        <Label rounded="md">Rounded MD</Label>
        <Label rounded="full">Rounded Full</Label>
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Mono + link</p>
      <div class="flex flex-wrap items-center gap-2">
        <Label variant="ghost" mono>v2.0.0</Label>
        <Label variant="secondary" mono>1080p</Label>
        <Label variant="info" href="#label">Link label</Label>
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- Meta -->
{#if visibleIds.has('meta')}
  <ComponentCard
    name="Meta"
    paths={['meta/CodeBlock', 'meta/JsonView']}
    description="CodeBlock renders syntax-highlighted code (SQL, JSON, plaintext) via highlight.js with an optional label and icon slot. JsonView renders a JSON object with highlight.js and auto-extracts SQL queries into separate highlighted blocks."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">CodeBlock (SQL)</p>
      <CodeBlock code="SELECT * FROM profiles\nWHERE name = 'HD-1080p'\nORDER BY id;" language="sql" label="Query" />
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">CodeBlock (JSON)</p>
      <CodeBlock code={'{\n  "name": "HD-1080p",\n  "cutoff": 7,\n  "items": [4, 7, 3]\n}'} language="json" />
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">JsonView (with queries)</p>
      <div class="rounded-lg border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-950">
        <JsonView
          data={{
            name: 'HD-1080p',
            cutoff: 7,
            upgradesAllowed: true,
            queries: [
              "INSERT INTO profiles (name) VALUES ('HD-1080p');",
              "UPDATE profiles SET cutoff = 7 WHERE name = 'HD-1080p';",
            ],
          }}
        />
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- Modal -->
{#if visibleIds.has('modal')}
  <ComponentCard
    name="Modal"
    paths={['modal/Modal', 'modal/InfoModal', 'modal/DirtyModal']}
    description="Modal is the base confirm/cancel dialog with header, body slot, footer buttons, size/height options, loading state, and danger variant. InfoModal is a read-only modal with close button and body slot. DirtyModal is a pre-configured Modal for unsaved changes warnings (no unique styling)."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Modal (confirm/cancel)</p>
      <div class="flex flex-wrap items-center gap-2">
        <Button text="Open Modal" variant="primary" size="sm" on:click={() => (demoModalOpen = true)} />
        <Button
          text="Open Danger Modal"
          variant="danger"
          size="sm"
          on:click={() => {
            demoModalDanger = true;
            demoModalOpen = true;
          }}
        />
      </div>
      <Modal
        bind:open={demoModalOpen}
        header={demoModalDanger ? 'Delete Profile' : 'Confirm Action'}
        bodyMessage={demoModalDanger
          ? 'This will permanently delete the profile. This cannot be undone.'
          : 'Are you sure you want to proceed with this action?'}
        confirmText={demoModalDanger ? 'Delete' : 'Confirm'}
        confirmDanger={demoModalDanger}
        on:confirm={() => {
          demoModalOpen = false;
          demoModalDanger = false;
        }}
        on:cancel={() => {
          demoModalOpen = false;
          demoModalDanger = false;
        }}
      />
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">InfoModal (read-only)</p>
      <Button text="Open Info Modal" variant="secondary" size="sm" on:click={() => (demoInfoModalOpen = true)} />
      <InfoModal bind:open={demoInfoModalOpen} header="About Profiles">
        <div class="space-y-2 text-sm text-neutral-600 dark:text-neutral-400">
          <p>Profiles define quality preferences for your media library.</p>
          <p>Each profile can have custom formats, quality cutoffs, and upgrade rules.</p>
        </div>
      </InfoModal>
    </div>
  </ComponentCard>
{/if}

<!-- Navigation -->
{#if visibleIds.has('navigation')}
  <ComponentCard
    name="Tabs"
    paths={['navigation/tabs/Tabs']}
    description="Responsive tab bar with active state underline, optional icons, breadcrumb, and back button. On mobile (when responsive), collapses to a dropdown select. Navbar, pageNav, bottomNav, accentPicker, themeToggle are app chrome — visible in the live layout already."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">With icons + breadcrumb</p>
      <Tabs
        tabs={[
          { label: 'Overview', href: '#tab-overview', active: true, icon: Info },
          { label: 'Settings', href: '#tab-settings', active: false, icon: Settings },
          { label: 'Logs', href: '#tab-logs', active: false, icon: FileText },
        ]}
        breadcrumb={{ parent: { label: 'Dev', href: '/dev' }, current: 'Components' }}
      />
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Plain tabs</p>
      <Tabs
        tabs={[
          { label: 'General', href: '#tab-general', active: true },
          { label: 'Advanced', href: '#tab-advanced', active: false },
          { label: 'Danger Zone', href: '#tab-danger', active: false },
        ]}
      />
    </div>
  </ComponentCard>
{/if}

<!-- Table -->
{#if visibleIds.has('table')}
  <ComponentCard
    name="Table"
    paths={['table/Table', 'table/ExpandableTable', 'table/ReorderableList', 'table/TableActionButton']}
    description="Table is a generic sortable data table with responsive mobile card layout. ExpandableTable adds expandable rows with chevron toggles. ReorderableList provides drag-and-drop ordering. TableActionButton is a compact icon button for table row actions."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">
        Table (sortable, click headers)
      </p>
      <Table columns={demoTableColumns} data={demoTableData} compact>
        <svelte:fragment slot="actions" let:row>
          <TableActionButton icon={Trash2} title="Delete" variant="danger" />
        </svelte:fragment>
      </Table>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">
        ExpandableTable (click rows to expand)
      </p>
      <ExpandableTable columns={demoTableColumns} data={demoTableData} getRowId={(row) => row.id} compact>
        <svelte:fragment slot="expanded" let:row>
          <p class="text-sm text-neutral-500 dark:text-neutral-400">
            Details for {row.name} — score: {row.score}, status: {row.status}
          </p>
        </svelte:fragment>
      </ExpandableTable>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">
        ReorderableList (drag to reorder)
      </p>
      <section aria-label="Reorderable list demo">
        <ReorderableList
          items={demoReorderItems}
          getKey={(item) => item.id}
          onReorder={(items) => (demoReorderItems = items)}
        >
          <svelte:fragment let:item let:index>
            <div class="flex items-center gap-3">
              <span class="font-mono text-xs text-neutral-400">{index + 1}</span>
              <span class="text-sm text-neutral-700 dark:text-neutral-300">{item.label}</span>
            </div>
          </svelte:fragment>
        </ReorderableList>
      </section>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">TableActionButton variants</p>
      <div class="flex items-center gap-2">
        <TableActionButton icon={Info} title="Info" variant="neutral" />
        <TableActionButton icon={Trash2} title="Delete" variant="danger" />
        <TableActionButton icon={Settings} title="Settings" variant="accent" />
        <TableActionButton icon={Info} title="Small" variant="neutral" size="sm" />
        <TableActionButton icon={Info} title="Disabled" variant="neutral" disabled />
      </div>
    </div>
  </ComponentCard>
{/if}

<!-- Toggle -->
{#if visibleIds.has('toggle')}
  <ComponentCard
    name="Toggle"
    paths={['toggle/Toggle']}
    description="Card-style toggle with optional label text and IconCheckbox on the right. Supports color variants, disabled state, and fires change events."
  >
    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Colors</p>
      <div class="grid gap-3 md:grid-cols-2">
        <Toggle color="accent" bind:checked={demoToggleAccent} label="Accent" />
        <Toggle color="green" bind:checked={demoToggleGreen} label="Green" />
        <Toggle color="red" bind:checked={demoToggleRed} label="Red" />
        <Toggle color="amber" bind:checked={demoToggleAmber} label="Amber" />
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">Disabled</p>
      <div class="flex flex-wrap items-center gap-4">
        <Toggle color="accent" checked disabled label="Disabled on" />
        <Toggle color="accent" checked={false} disabled label="Disabled off" />
      </div>
    </div>

    <div class="space-y-3">
      <p class="text-xs font-medium text-neutral-500 uppercase dark:text-neutral-400">No label</p>
      <div class="flex flex-wrap items-center gap-4">
        <Toggle color="accent" bind:checked={demoToggleAccent} ariaLabel="Accent toggle" />
        <Toggle color="green" bind:checked={demoToggleGreen} ariaLabel="Green toggle" />
      </div>
    </div>
  </ComponentCard>
{/if}
