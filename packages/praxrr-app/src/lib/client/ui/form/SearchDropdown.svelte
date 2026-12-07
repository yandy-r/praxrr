<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { clickOutside } from '#lib/client/utils/clickOutside.ts';
  import { uniqueId } from '#lib/client/utils/uniqueId.ts';
  import FormInput from '#ui/form/FormInput.svelte';

  type Option = {
    value: string;
    label: string;
    [key: string]: unknown;
  };

  export let options: Option[] = [];
  export let value: string | null = null;
  export let placeholder: string = 'Search...';
  export let disabled: boolean = false;
  export let fullWidth: boolean = true;
  export let label: string = 'Search';
  export let description: string = '';
  export let name: string = '';
  export let hideLabel: boolean = true;
  export let size: 'sm' | 'md' | 'lg' = 'md';
  export let constrainMenuHeight: boolean = true;

  const dispatch = createEventDispatcher<{ change: string }>();

  let open = false;
  let searchQuery = '';
  let inputElement: HTMLInputElement | HTMLTextAreaElement | null = null;
  let highlightedIndex = -1;
  const dropdownId = uniqueId('search-options');
  const inputId = uniqueId('search-input');

  $: selectedOption = options.find((opt) => opt.value === value);
  $: if (!open) {
    searchQuery = selectedOption?.label ?? '';
  }
  $: filteredOptions = options.filter((opt) => opt.label.toLowerCase().includes(searchQuery.toLowerCase()));
  $: hasClear = value != null && value !== '';
  $: if (open) {
    if (filteredOptions.length === 0) {
      highlightedIndex = -1;
    } else if (highlightedIndex < 0 || highlightedIndex >= filteredOptions.length) {
      const selectedIndex = selectedOption
        ? filteredOptions.findIndex((opt) => opt.value === selectedOption.value)
        : -1;
      highlightedIndex = selectedIndex >= 0 ? selectedIndex : 0;
    }
  } else {
    highlightedIndex = -1;
  }

  function moveHighlight(direction: 1 | -1) {
    if (filteredOptions.length === 0) {
      highlightedIndex = -1;
      return;
    }
    if (highlightedIndex < 0 || highlightedIndex >= filteredOptions.length) {
      highlightedIndex = direction === 1 ? 0 : filteredOptions.length - 1;
      return;
    }
    highlightedIndex = (highlightedIndex + direction + filteredOptions.length) % filteredOptions.length;
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (disabled) return;
    if (event.target !== inputElement && event.key !== 'Escape') return;

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!open) open = true;
        moveHighlight(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (!open) open = true;
        moveHighlight(-1);
        break;
      case 'Enter':
        if (open && filteredOptions.length > 0) {
          event.preventDefault();
          const index = highlightedIndex >= 0 && highlightedIndex < filteredOptions.length ? highlightedIndex : 0;
          selectOption(filteredOptions[index]);
        }
        break;
      case 'Escape':
        if (open) {
          event.preventDefault();
          event.stopPropagation();
          inputElement?.focus();
          close();
        }
        break;
    }
  }

  function handleInput(event: CustomEvent<string>) {
    searchQuery = event.detail;
    open = true;
    highlightedIndex = 0;
  }

  function handleFocus() {
    if (!disabled) {
      open = true;
    }
  }

  function close() {
    open = false;
  }

  function handleBlur() {
    setTimeout(() => {
      open = false;
    }, 100);
  }

  function selectOption(option: Option) {
    searchQuery = option.label;
    dispatch('change', option.value);
    open = false;
    highlightedIndex = -1;
  }

  function clearSelection() {
    searchQuery = '';
    dispatch('change', '');
    open = true;
    highlightedIndex = 0;
    inputElement?.focus();
  }
</script>

<!-- svelte-ignore a11y-no-static-element-interactions -- keydown is delegated from the combobox input inside; see handleKeyDown's target check. -->
<div class="relative" use:clickOutside={close} class:w-full={fullWidth} on:keydown={handleKeyDown}>
  <FormInput
    {label}
    {description}
    {name}
    id={name || inputId}
    role="combobox"
    aria-haspopup="listbox"
    aria-expanded={open && filteredOptions.length > 0}
    aria-controls={dropdownId}
    aria-autocomplete="list"
    aria-activedescendant={open && highlightedIndex >= 0 ? `${dropdownId}-${highlightedIndex}` : undefined}
    {placeholder}
    {disabled}
    {size}
    {hideLabel}
    bind:value={searchQuery}
    bind:inputElement
    on:input={handleInput}
    on:focus={handleFocus}
    on:blur={handleBlur}
  >
    <svelte:fragment slot="suffix">
      {#if hasClear}
        <button
          type="button"
          on:mousedown|preventDefault
          on:click={clearSelection}
          aria-label="Clear selection"
          class="text-neutral-400 hover:text-neutral-600 dark:text-neutral-500 dark:hover:text-neutral-300"
        >
          <svg class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      {/if}
    </svelte:fragment>
  </FormInput>

  {#if open && filteredOptions.length > 0}
    <div
      id={dropdownId}
      aria-label={label}
      role="listbox"
      class="absolute top-full z-50 mt-1 w-full overflow-y-auto rounded-xl border border-neutral-300 bg-white p-1 shadow-sm dark:border-neutral-700/60 dark:bg-neutral-800 {constrainMenuHeight
        ? 'max-h-60'
        : ''}"
    >
      {#each filteredOptions as option, index}
        {@const isHighlighted = highlightedIndex === index}
        {@const isSelected = option.value === value}
        <button
          type="button"
          id={`${dropdownId}-${index}`}
          tabindex="-1"
          role="option"
          aria-selected={isSelected}
          on:mouseenter={() => (highlightedIndex = index)}
          on:mousedown|preventDefault
          on:click={() => selectOption(option)}
          class="w-full rounded-xl px-3 py-2 text-left text-sm transition-colors {isHighlighted
            ? 'bg-neutral-100 text-neutral-900 dark:bg-neutral-700/40 dark:text-neutral-100'
            : 'text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-800'} {isSelected
            ? 'font-medium'
            : ''}"
        >
          <slot name="item" {option}>
            {option.label}
          </slot>
        </button>
      {/each}
    </div>
  {/if}
</div>
