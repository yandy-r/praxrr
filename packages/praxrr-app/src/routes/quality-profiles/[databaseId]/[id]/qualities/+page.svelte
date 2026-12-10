<script lang="ts">
  import { tick, onMount, onDestroy } from 'svelte';
  import { Info, Save, Loader2, Layers } from 'lucide-svelte';
  import QualitiesInfoModal from './components/QualitiesInfoModal.svelte';
  import QualityItemRow from './components/QualityItemRow.svelte';
  import QualityGroupEditor from './components/QualityGroupEditor.svelte';
  import StickyCard from '#ui/card/StickyCard.svelte';
  import Button from '#ui/button/Button.svelte';
  import { alertStore } from '#lib/client/alerts/store.ts';
  import { enhance } from '$app/forms';
  import { current, isDirty, initEdit, update } from '#lib/client/stores/dirty.ts';
  import type { PageData } from './$types';
  import { buildAppScopeLabels, buildQualitiesFormData } from '#shared/pcd/qualities/merge.ts';
  import type { OrderedItem } from './qualitiesGroupModal.ts';

  export let data: PageData;

  let showInfoModal = false;

  // Dirty-tracking baseline = the rendered list (stored ladder + disabled additions).
  $: initialData = buildQualitiesFormData(data.qualities);
  // "Radarr only"-style labels for additions not supported by every target app of the profile.
  $: appScopeLabels = buildAppScopeLabels(data.qualities);

  // Initialize dirty tracking
  $: initEdit(initialData);

  // Reactive getters for current values
  $: mainBucket = ($current.orderedItems ?? []) as OrderedItem[];
  $: hasEnabledItems = mainBucket.some((item) => item.enabled);

  // Save state
  let isSaving = false;
  let selectedLayer: 'user' | 'base' = data.canWriteToBase ? 'base' : 'user';
  let formElement: HTMLFormElement;

  // Mobile detection
  let isMobile = false;
  let mediaQuery: MediaQueryList | null = null;

  // Drag state (local, not tracked for dirty)
  let draggedQualityFromMain: { item: OrderedItem; index: number } | null = null;
  let lastTargetIndex: number | null = null;
  let hoverTargetIndex: number | null = null;
  let willCreateGroup: boolean = false;
  let willAddToGroup: boolean = false;
  let groupingMode: boolean = false;
  let lastPointerEvent: PointerEvent | null = null;

  // Group modal editor (owns group modal state)
  let groupEditor: QualityGroupEditor;

  onMount(() => {
    if (typeof window !== 'undefined') {
      mediaQuery = window.matchMedia('(max-width: 767px)');
      isMobile = mediaQuery.matches;
      mediaQuery.addEventListener('change', handleMediaChange);
    }
  });

  onDestroy(() => {
    if (mediaQuery) {
      mediaQuery.removeEventListener('change', handleMediaChange);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerup', handlePointerUp);
    }
  });

  function handleMediaChange(e: MediaQueryListEvent) {
    isMobile = e.matches;
  }

  // Helper to update mainBucket in the store
  function updateMainBucket(newBucket: OrderedItem[]) {
    update('orderedItems', newBucket);
  }

  function getTargetFromPoint(x: number, y: number): { item: OrderedItem; index: number } | null {
    const el = document.elementFromPoint(x, y);
    const card = el?.closest('[data-quality-index]') as HTMLElement | null;
    if (!card) return null;
    const idx = parseInt(card.dataset.qualityIndex!, 10);
    if (isNaN(idx) || idx < 0 || idx >= mainBucket.length) return null;
    return { item: mainBucket[idx], index: idx };
  }

  function handlePointerDown(e: PointerEvent, item: OrderedItem, index: number) {
    if (isMobile) return;
    // Ignore clicks on interactive children (buttons, checkboxes, inputs)
    const target = e.target as HTMLElement;
    if (target.closest('button, [role="checkbox"], input, a')) return;

    e.preventDefault();
    document.body.classList.add('dragging');
    draggedQualityFromMain = { item, index };
    lastPointerEvent = e;

    document.addEventListener('pointermove', handlePointerMove);
    document.addEventListener('pointerup', handlePointerUp);
  }

  function handlePointerMove(e: PointerEvent) {
    if (!draggedQualityFromMain) return;
    lastPointerEvent = e;

    const target = getTargetFromPoint(e.clientX, e.clientY);
    if (!target || target.index === draggedQualityFromMain.index) {
      hoverTargetIndex = null;
      willCreateGroup = false;
      willAddToGroup = false;
      return;
    }

    const draggedItem = draggedQualityFromMain.item;
    const isGroupingMode = e.ctrlKey || e.metaKey || groupingMode;

    hoverTargetIndex = target.index;

    if (isGroupingMode && draggedItem.type === 'quality') {
      if (target.item.type === 'quality') {
        willCreateGroup = true;
        willAddToGroup = false;
      } else if (target.item.type === 'group') {
        willCreateGroup = false;
        willAddToGroup = true;
      } else {
        willCreateGroup = false;
        willAddToGroup = false;
      }
    } else {
      willCreateGroup = false;
      willAddToGroup = false;

      if (lastTargetIndex === target.index) return;
      lastTargetIndex = target.index;

      const newBucket = [...mainBucket];
      const sourceIndex = draggedQualityFromMain.index;
      const [movedItem] = newBucket.splice(sourceIndex, 1);
      newBucket.splice(target.index, 0, movedItem);

      newBucket.forEach((item, index) => {
        item.position = index;
      });

      updateMainBucket(newBucket);
      draggedQualityFromMain.index = target.index;
    }
  }

  function handlePointerUp(e: PointerEvent) {
    if (!draggedQualityFromMain) {
      resetDragState();
      return;
    }

    const target = getTargetFromPoint(e.clientX, e.clientY);
    if (target && target.index !== draggedQualityFromMain.index) {
      const draggedItem = draggedQualityFromMain.item;
      const sourceIndex = draggedQualityFromMain.index;
      const isGroupingMode = e.ctrlKey || e.metaKey || groupingMode;

      if (isGroupingMode && draggedItem.type === 'quality') {
        if (target.item.type === 'quality') {
          const newGroup: OrderedItem = {
            type: 'group',
            name: `${draggedItem.name} + ${target.item.name}`,
            position: target.index,
            enabled: true,
            upgradeUntil: draggedItem.upgradeUntil || target.item.upgradeUntil,
            members: [{ name: draggedItem.name }, { name: target.item.name }],
          };

          const newBucket = [...mainBucket];
          const indicesToRemove = [sourceIndex, target.index].sort((a, b) => b - a);
          indicesToRemove.forEach((idx) => newBucket.splice(idx, 1));
          const insertPos = Math.min(sourceIndex, target.index);
          newBucket.splice(insertPos, 0, newGroup);

          newBucket.forEach((item, index) => {
            item.position = index;
          });
          updateMainBucket(newBucket);
        } else if (target.item.type === 'group') {
          const newBucket = [...mainBucket];
          const targetGroup = { ...newBucket[target.index] };

          if (!targetGroup.members) targetGroup.members = [];
          targetGroup.members = [
            ...targetGroup.members,
            {
              name: draggedItem.name,
            },
          ];

          newBucket[target.index] = targetGroup;
          newBucket.splice(sourceIndex, 1);

          newBucket.forEach((item, index) => {
            item.position = index;
          });
          updateMainBucket(newBucket);
        }
      }
    }

    resetDragState();
  }

  function resetDragState() {
    draggedQualityFromMain = null;
    lastTargetIndex = null;
    hoverTargetIndex = null;
    willCreateGroup = false;
    willAddToGroup = false;
    lastPointerEvent = null;
    document.removeEventListener('pointermove', handlePointerMove);
    document.removeEventListener('pointerup', handlePointerUp);
    document.body.classList.remove('dragging');
  }

  function moveItem(index: number, direction: 'up' | 'down') {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= mainBucket.length) return;

    const newBucket = [...mainBucket];
    const [movedItem] = newBucket.splice(index, 1);
    newBucket.splice(targetIndex, 0, movedItem);

    newBucket.forEach((item, idx) => {
      item.position = idx;
    });
    updateMainBucket(newBucket);
  }

  function toggleEnabled(index: number) {
    if (mainBucket[index].enabled && mainBucket[index].upgradeUntil) {
      alertStore.add(
        'warning',
        'Cannot disable an item that is set as "Upgrade Until". Please remove the "Upgrade Until" flag first.'
      );
      return;
    }

    const newBucket = [...mainBucket];
    newBucket[index] = { ...newBucket[index], enabled: !newBucket[index].enabled };
    updateMainBucket(newBucket);
  }

  function toggleUpgradeUntil(index: number) {
    const newBucket = [...mainBucket];

    if (!newBucket[index].enabled) {
      newBucket[index] = { ...newBucket[index], enabled: true };
      alertStore.add('info', 'Item was automatically enabled because "Upgrade Until" requires it to be enabled.');
    }

    newBucket.forEach((item, i) => {
      newBucket[i] = { ...item, upgradeUntil: i === index };
    });
    updateMainBucket(newBucket);
  }

  function collapseGroup(group: OrderedItem) {
    if (group.type !== 'group' || !group.members) return;

    const groupIndex = mainBucket.findIndex((item) => item.type === 'group' && item.name === group.name);
    if (groupIndex === -1) return;

    const newQualities: OrderedItem[] = group.members.map((member, index) => ({
      type: 'quality' as const,
      name: member.name,
      position: groupIndex + index,
      enabled: group.enabled,
      upgradeUntil: index === 0 ? group.upgradeUntil : false,
    }));

    const newBucket = [...mainBucket];
    newBucket.splice(groupIndex, 1, ...newQualities);

    newBucket.forEach((item, index) => {
      item.position = index;
    });

    updateMainBucket(newBucket);
  }

  async function handleSaveClick() {
    if (!hasEnabledItems) return;
    selectedLayer = data.canWriteToBase ? 'base' : 'user';
    await tick();
    formElement?.requestSubmit();
  }
</script>

<svelte:head>
  <title>{data.profileName} - Qualities - {data.currentDatabase.name} - Praxrr</title>
</svelte:head>

<StickyCard position="top">
  <svelte:fragment slot="left">
    <h1 class="text-neutral-900 dark:text-neutral-50">Qualities</h1>
    <p class="text-neutral-600 dark:text-neutral-400">Configure ordering, grouping, and upgrade behavior.</p>
  </svelte:fragment>
  <svelte:fragment slot="right">
    <div class="flex items-center gap-2">
      <Button
        text="Info"
        icon={Info}
        iconColor="text-blue-600 dark:text-blue-400"
        on:click={() => (showInfoModal = true)}
      />
      <Button
        text="Create Group"
        icon={Layers}
        iconColor="text-accent-600 dark:text-accent-400"
        on:click={() => groupEditor.openCreateGroupModal()}
      />
      <Button
        disabled={isSaving || !$isDirty || !hasEnabledItems}
        icon={isSaving ? Loader2 : Save}
        iconColor="text-blue-600 dark:text-blue-400"
        text={isSaving ? 'Saving...' : 'Save'}
        on:click={handleSaveClick}
      />
    </div>
  </svelte:fragment>
</StickyCard>

<!-- Hidden form for submission -->
<form
  bind:this={formElement}
  method="POST"
  action="?/update"
  class="hidden"
  use:enhance={() => {
    isSaving = true;
    return async ({ result, update: formUpdate }) => {
      isSaving = false;
      if (result.type === 'success') {
        alertStore.add('success', 'Qualities saved!');
        await formUpdate();
      } else if (result.type === 'failure') {
        const message = (result.data as { error?: string })?.error || 'Failed to save';
        alertStore.add('error', message);
      }
    };
  }}
>
  <input type="hidden" name="orderedItems" value={JSON.stringify(mainBucket)} />
  <input type="hidden" name="layer" value={selectedLayer} />
</form>

<div class="mt-6 space-y-6 md:px-4">
  {#if data.qualities.arrTargetUnresolved}
    <div
      class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/40 dark:bg-amber-900/20 dark:text-amber-200"
      role="status"
    >
      No target Arr app could be determined for this profile, so no qualities can be added here. Add an Arr-specific
      custom format score or import qualities to choose target apps.
    </div>
  {/if}
  <div class="space-y-4">
    {#each mainBucket as item, index (item.type === 'quality' ? `quality-${item.name}-${index}` : `group-${item.name}-${index}`)}
      <div
        data-quality-index={index}
        on:pointerdown={(e) => handlePointerDown(e, item, index)}
        on:click={() => toggleEnabled(index)}
        on:keydown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleEnabled(index);
          }
        }}
        class="relative rounded-xl border border-neutral-300 bg-white p-3 select-none dark:border-neutral-700/60 dark:bg-neutral-800/50 {isMobile
          ? ''
          : 'cursor-grab'} {draggedQualityFromMain?.index === index ? 'scale-95 opacity-50' : ''}"
        style="transition: opacity 100ms, transform 100ms;"
        role="button"
        tabindex="0"
      >
        <QualityItemRow
          {item}
          {index}
          itemCount={mainBucket.length}
          {hoverTargetIndex}
          {willCreateGroup}
          {willAddToGroup}
          {appScopeLabels}
          on:edit={() => groupEditor.openEditGroupModal(item, index)}
          on:collapse={() => collapseGroup(item)}
          on:move={(e) => moveItem(index, e.detail)}
          on:toggleUpgradeUntil={() => toggleUpgradeUntil(index)}
          on:toggleEnabled={() => toggleEnabled(index)}
        />
      </div>
    {/each}
    <div class="h-[30px]"></div>
  </div>
</div>

<QualitiesInfoModal bind:open={showInfoModal} />

<QualityGroupEditor bind:this={groupEditor} {mainBucket} {updateMainBucket} />

<style>
  :global(body.dragging),
  :global(body.dragging *) {
    cursor: grabbing !important;
  }
</style>
