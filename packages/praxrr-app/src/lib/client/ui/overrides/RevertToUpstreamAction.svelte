<script lang="ts">
  import { createEventDispatcher, onDestroy } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '#stores/page.ts';
  import { alertStore } from '#alerts/store.ts';
  import Button from '#ui/button/Button.svelte';
  import { revertedMessage, revertOverrides } from '#lib/client/overrides/api.ts';
  import { isDirty } from '#lib/client/stores/dirty.ts';
  import { RotateCcw } from 'lucide-svelte';
  import RevertOverridesModal from './RevertOverridesModal.svelte';
  import { entityKey, type EditPageRevert, type EntityRef, type RevertTarget } from './overrideTarget.ts';

  /**
   * "Revert to upstream" for an entity edit page. Keep it mounted with `override` null when the entity
   * has no local overrides: it hides itself, and must outlive the reload that clears `override`.
   */
  export let databaseId: number;
  export let override: EditPageRevert | null;

  /** `reverted`: the page data is fresh; remount the form, which only reads its data on mount. */
  const dispatch = createEventDispatcher<{ reverted: void }>();

  let target: RevertTarget | null = null;
  let groupEntities: EntityRef[] = [];
  let reverting = false;

  // History navigation can reuse this component for another entity or database while the dialog is open.
  // Close it then, so a confirmation never applies to a different page than the one it was opened on.
  let pageKey: string | null = null;
  $: pageKey = override && `${databaseId}|${entityKey(override)}`;
  $: closeDialog(pageKey);
  onDestroy(() => (pageKey = null));

  function closeDialog(_pageKey: string | null) {
    target = null;
    groupEntities = [];
  }

  function open() {
    if (!override || $isDirty) return;
    const { entityType, arrType, name, kind } = override;
    groupEntities = [];
    target = { entity: { entityType, arrType, name, kind }, opIds: null, cascadeGroup: false };
  }

  function cancel() {
    if (!reverting) target = null;
  }

  async function reload(href: string) {
    await goto(href, { refreshAll: true, replaceState: true });
    dispatch('reverted');
  }

  async function confirm() {
    if (!target || !override || reverting) return;
    const current = target;
    const { afterRevertHref } = override;
    const startedOn = pageKey;
    reverting = true;
    try {
      const outcome = await revertOverrides(databaseId, current);
      const stillHere = pageKey === startedOn;
      if (outcome.type === 'group') {
        if (!stillHere) return;
        groupEntities = outcome.entities;
        target = { ...current, cascadeGroup: true };
        alertStore.add('warning', outcome.message);
        return;
      }
      target = null;
      if (outcome.type === 'rejected') {
        const hint = outcome.status === 409 ? " Review them in the database's Local overrides tab." : '';
        alertStore.add('error', `${outcome.message}${hint}`);
        // 404: the overrides are already gone, so this page is stale.
        if (outcome.status === 404 && stillHere) await reload($page.url.pathname);
        return;
      }
      alertStore.add('success', revertedMessage(current.entity.name, outcome.result));
      // Do not pull the user back if they navigated away while the revert was running.
      if (stillHere) await reload(afterRevertHref);
    } catch (error) {
      target = null;
      alertStore.add('error', error instanceof Error ? error.message : 'Failed to revert');
    } finally {
      reverting = false;
    }
  }
</script>

{#if override}
  <Button
    text="Revert to upstream"
    icon={RotateCcw}
    disabled={reverting || $isDirty}
    title={$isDirty ? 'Save or discard your changes first' : ''}
    responsive
    hideTextOnMobile
    on:click={open}
  />
{/if}

<RevertOverridesModal revertTarget={target} {reverting} {groupEntities} on:confirm={confirm} on:cancel={cancel} />
