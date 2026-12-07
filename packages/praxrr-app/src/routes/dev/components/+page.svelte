<script lang="ts">
  import ActionsBar from '#ui/actions/ActionsBar.svelte';
  import SearchAction from '#ui/actions/SearchAction.svelte';
  import { createSearchStore } from '#lib/client/stores/search.ts';
  import LayoutDemos from './LayoutDemos.svelte';
  import FormDemos from './FormDemos.svelte';
  import DisplayDemos from './DisplayDemos.svelte';

  const search = createSearchStore();
  const debouncedQuery = search.debouncedQuery;
  let demoDropdownOpen = false;

  interface Section {
    id: string;
    name: string;
    category: string;
  }

  const sections: Section[] = [
    { id: 'actions', name: 'Actions', category: 'actions' },
    { id: 'arr', name: 'Arr', category: 'arr' },
    { id: 'badge', name: 'Badge', category: 'badge' },
    { id: 'button', name: 'Button', category: 'button' },
    { id: 'card', name: 'Card', category: 'card' },
    { id: 'card-grid', name: 'CardGrid', category: 'card' },
    { id: 'dropdown', name: 'Dropdown', category: 'dropdown' },
    { id: 'form-input', name: 'FormInput', category: 'form' },
    { id: 'number-input', name: 'NumberInput', category: 'form' },
    { id: 'icon-checkbox', name: 'IconCheckbox', category: 'form' },
    { id: 'tag-input', name: 'TagInput', category: 'form' },
    { id: 'search-dropdown', name: 'SearchDropdown', category: 'form' },
    { id: 'markdown-input', name: 'MarkdownInput', category: 'form' },
    { id: 'range-scale', name: 'RangeScale', category: 'form' },
    { id: 'key-value-list', name: 'KeyValueList', category: 'form' },
    { id: 'label', name: 'Label', category: 'label' },
    { id: 'meta', name: 'Meta', category: 'meta' },
    { id: 'modal', name: 'Modal', category: 'modal' },
    { id: 'navigation', name: 'Navigation', category: 'navigation' },
    { id: 'table', name: 'Table', category: 'table' },
    { id: 'toggle', name: 'Toggle', category: 'toggle' },
  ];

  $: visibleIds = getVisibleIds(sections, $debouncedQuery);

  function getVisibleIds(items: Section[], query: string): Set<string> {
    if (!query) return new Set(items.map((s) => s.id));
    const q = query.toLowerCase();
    return new Set(
      items.filter((s) => s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q)).map((s) => s.id)
    );
  }
</script>

<svelte:head>
  <title>Components | Dev</title>
</svelte:head>

<div class="space-y-6 px-4 pt-8 pb-8 md:px-8 md:pt-12">
  <h1 class="text-2xl font-bold text-neutral-900 dark:text-neutral-100">Component Library</h1>

  <ActionsBar>
    <SearchAction searchStore={search} placeholder="Search components..." responsive />
  </ActionsBar>

  {#if visibleIds.size === 0}
    <div
      class="rounded-lg border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-neutral-900"
    >
      <p class="text-neutral-500 dark:text-neutral-400">No components match your search.</p>
    </div>
  {/if}

  <LayoutDemos {visibleIds} />
  <FormDemos {visibleIds} />
  <DisplayDemos {visibleIds} />
</div>
