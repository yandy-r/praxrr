<script lang="ts">
  import { createEventDispatcher } from 'svelte';
  import { X, Check, ArrowUp, ChevronUp, ChevronDown, Pencil } from 'lucide-svelte';
  import IconCheckbox from '#lib/client/ui/form/IconCheckbox.svelte';
  import Button from '#ui/button/Button.svelte';
  import Badge from '#ui/badge/Badge.svelte';
  import type { OrderedItem } from '../qualitiesGroupModal.ts';

  export let item: OrderedItem;
  export let index: number;
  export let itemCount: number;
  export let hoverTargetIndex: number | null;
  export let willCreateGroup: boolean;
  export let willAddToGroup: boolean;
  export let appScopeLabels: Map<string, string>;

  const dispatch = createEventDispatcher<{
    edit: void;
    collapse: void;
    move: 'up' | 'down';
    toggleUpgradeUntil: void;
    toggleEnabled: void;
  }>();
</script>

{#if hoverTargetIndex === index && willCreateGroup}
  <div
    class="pointer-events-none absolute inset-0 rounded-lg border-2 border-dashed border-green-500 bg-green-50/30 dark:border-green-400 dark:bg-green-950/30"
  ></div>
{/if}
{#if hoverTargetIndex === index && willAddToGroup}
  <div
    class="border-accent-500 bg-accent-50/30 dark:border-accent-400 dark:bg-accent-950/30 pointer-events-none absolute inset-0 rounded-lg border-2 border-dashed"
  ></div>
{/if}
<div class="relative flex items-center justify-between">
  <div class="flex-1">
    <div class="font-medium text-neutral-900 dark:text-neutral-100">
      {#if item.type === 'group'}
        <span
          class="hover:text-accent-600 dark:hover:text-accent-400 cursor-pointer"
          on:click|stopPropagation={() => dispatch('edit')}
          on:keydown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              dispatch('edit');
            }
          }}
          role="button"
          tabindex="0"
        >
          {item.name}
        </span>
      {:else}
        {item.name}
        {#if appScopeLabels.has(item.name)}
          <Badge variant="neutral">{appScopeLabels.get(item.name)}</Badge>
        {/if}
      {/if}
    </div>
    {#if item.type === 'group' && item.members}
      <div class="mt-1 hidden text-xs text-neutral-600 md:block dark:text-neutral-400">
        {item.members.map((m) => m.name).join(', ')}
      </div>
    {/if}
  </div>
  <div class="flex items-center gap-3">
    <div class="flex items-center gap-1 md:hidden">
      {#if item.type === 'group'}
        <Button
          icon={X}
          size="xs"
          title="Collapse group into individual qualities"
          on:click={(e) => {
            e.stopPropagation();
            dispatch('collapse');
          }}
        />
        <Button
          icon={Pencil}
          size="xs"
          title="Edit group"
          on:click={(e) => {
            e.stopPropagation();
            dispatch('edit');
          }}
        />
      {/if}
      <Button
        icon={ChevronUp}
        size="xs"
        title="Move up"
        disabled={index === 0}
        on:click={(e) => {
          e.stopPropagation();
          dispatch('move', 'up');
        }}
      />
      <Button
        icon={ChevronDown}
        size="xs"
        title="Move down"
        disabled={index === itemCount - 1}
        on:click={(e) => {
          e.stopPropagation();
          dispatch('move', 'down');
        }}
      />
    </div>
    {#if hoverTargetIndex === index && willCreateGroup}
      <div class="text-xs font-medium text-green-600 dark:text-green-400">Create Group</div>
    {:else if hoverTargetIndex === index && willAddToGroup}
      <div class="text-accent-600 dark:text-accent-400 text-xs font-medium">Add to Group</div>
    {/if}
    {#if item.type === 'group'}
      <span class="hidden md:inline-flex">
        <Button
          icon={X}
          size="xs"
          title="Collapse group into individual qualities"
          on:click={(e) => {
            e.stopPropagation();
            dispatch('collapse');
          }}
        />
      </span>
      <span class="hidden md:inline-flex">
        <Button
          icon={Pencil}
          size="xs"
          title="Edit group"
          on:click={(e) => {
            e.stopPropagation();
            dispatch('edit');
          }}
        />
      </span>
    {/if}
    <IconCheckbox
      label={`Upgrade until ${item.name}`}
      checked={item.upgradeUntil}
      icon={ArrowUp}
      color="#07CA07"
      shape="circle"
      stopPropagation
      on:click={() => dispatch('toggleUpgradeUntil')}
    />
    <IconCheckbox
      label={`Enable ${item.name}`}
      checked={item.enabled}
      icon={Check}
      color="blue"
      shape="circle"
      stopPropagation
      on:click={() => dispatch('toggleEnabled')}
    />
  </div>
</div>
{#if item.type === 'group' && item.members}
  <div
    class="mt-3 border-t border-neutral-200 pt-3 text-xs text-neutral-600 md:hidden dark:border-neutral-700 dark:text-neutral-400"
  >
    <div class="mt-1 text-sm text-neutral-900 dark:text-neutral-100">
      {item.members.map((m) => m.name).join(', ')}
    </div>
  </div>
{/if}
