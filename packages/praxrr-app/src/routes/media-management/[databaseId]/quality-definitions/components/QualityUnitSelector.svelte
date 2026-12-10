<script lang="ts">
  import { tick } from 'svelte';
  import { clickOutside } from '#lib/client/utils/clickOutside.ts';
  import { focusOutside } from '#lib/client/utils/focusOutside.ts';
  import { ChevronDown } from 'lucide-svelte';
  import Dropdown from '#ui/dropdown/Dropdown.svelte';
  import DropdownItem from '#ui/dropdown/DropdownItem.svelte';
  import type { UnitOption } from './qualityDefinitionsFormHelpers.ts';

  export let unitOptions: UnitOption[];
  export let selectedUnit: UnitOption;
  export let selectedUnitId: string;
  export let unitDropdownId: string;

  let showUnitDropdown = false;
  let unitTriggerEl: HTMLButtonElement | undefined;

  function closeUnitDropdown() {
    showUnitDropdown = false;
    unitTriggerEl?.focus();
  }

  async function toggleUnitDropdown(event: MouseEvent) {
    showUnitDropdown = !showUnitDropdown;
    if (showUnitDropdown && event.detail === 0) {
      await tick();
      document.getElementById(unitDropdownId)?.querySelector<HTMLElement>('[role="option"]')?.focus();
    }
  }

  function handleUnitTriggerKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && showUnitDropdown) {
      event.preventDefault();
      closeUnitDropdown();
    }
  }

  function selectUnit(unitId: string) {
    selectedUnitId = unitId;
    closeUnitDropdown();
  }
</script>

<!-- Unit selector (hidden on mobile) -->
<div
  class="relative hidden md:block"
  use:clickOutside={() => (showUnitDropdown = false)}
  use:focusOutside={() => (showUnitDropdown = false)}
>
  <button
    type="button"
    bind:this={unitTriggerEl}
    aria-haspopup="listbox"
    aria-expanded={showUnitDropdown}
    aria-controls={unitDropdownId}
    on:click={toggleUnitDropdown}
    on:keydown={handleUnitTriggerKeydown}
    class="flex items-center gap-2 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50 md:py-2 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
  >
    {selectedUnit.label}
    <ChevronDown size={14} class="transition-transform {showUnitDropdown ? 'rotate-180' : ''}" />
  </button>

  {#if showUnitDropdown}
    <Dropdown
      id={unitDropdownId}
      role="listbox"
      label="Size unit"
      onClose={closeUnitDropdown}
      position="left"
      minWidth="12rem"
    >
      {#each unitOptions as unit}
        <DropdownItem
          label="{unit.label} ({unit.short})"
          role="option"
          selected={selectedUnitId === unit.id}
          onSelect={() => selectUnit(unit.id)}
        />
      {/each}
    </Dropdown>
  {/if}
</div>
