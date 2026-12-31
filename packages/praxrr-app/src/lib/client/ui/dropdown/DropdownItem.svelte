<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import type { ComponentType } from 'svelte';
  import { Check } from 'lucide-svelte';

  export let icon: ComponentType | undefined = undefined;
  export let label: string;
  export let disabled: boolean = false;
  export let danger: boolean = false;
  export let selected: boolean = false;
  export let compact: boolean = false;
  export let onSelect: (() => void) | null = null;
  export let role: 'menuitem' | 'menuitemcheckbox' | 'menuitemradio' | 'option' = 'menuitem';

  const dispatch = createEventDispatcher<{ click: MouseEvent }>();

  $: sizeClasses = compact
    ? 'gap-2 px-2 py-1 text-xs first:rounded-t-lg last:rounded-b-lg'
    : 'gap-3 px-3 py-2 first:rounded-t-xl last:rounded-b-xl';

  $: stateClasses = disabled
    ? 'cursor-not-allowed text-neutral-400 dark:text-neutral-500'
    : danger
      ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900'
      : 'text-neutral-700 hover:bg-neutral-50 dark:text-neutral-200 dark:hover:bg-neutral-700';

  $: baseSurfaceClass = 'bg-white dark:bg-neutral-800';

  $: iconSize = compact ? 12 : 16;

  $: ariaChecked = role === 'menuitemcheckbox' || role === 'menuitemradio' ? selected : undefined;
  $: ariaSelected = role === 'option' ? selected : undefined;
  $: ariaCurrent = role === 'menuitem' && selected ? (true as const) : undefined;

  function handleClick(event: MouseEvent) {
    onSelect?.();
    dispatch('click', event);
  }
</script>

<button
  type="button"
  tabindex="-1"
  class="flex w-full items-center border-b border-neutral-200 text-left transition-colors last:border-b-0 dark:border-neutral-700/60 {baseSurfaceClass} {sizeClasses} {stateClasses}"
  {disabled}
  {role}
  aria-checked={ariaChecked}
  aria-selected={ariaSelected}
  aria-current={ariaCurrent}
  on:click={handleClick}
>
  {#if icon}
    <svelte:component this={icon} size={iconSize} />
  {/if}
  <span class="flex-1">{label}</span>
  {#if selected}
    <Check size={iconSize} class="text-accent-600 dark:text-accent-400" />
  {/if}
</button>
