<script lang="ts">
  import { alertStore } from '#alerts/store.ts';
  import Button from '#ui/button/Button.svelte';
  import RevertToUpstreamAction from '#ui/overrides/RevertToUpstreamAction.svelte';
  import type { EditPageRevert } from '#ui/overrides/overrideTarget.ts';
  import CopyToDatabaseModal from './CopyToDatabaseModal.svelte';
  import { downloadBundle } from '#lib/client/bundles/api.ts';
  import { isDirty } from '#lib/client/stores/dirty.ts';
  import type { EntityType } from '#shared/pcd/portable.ts';
  import { Copy, Download } from 'lucide-svelte';

  /**
   * Entity-level actions for a single PCD entity edit page: bundle export/copy (same wiring as the list-row
   * actions) and, when the entity is locally modified, revert to upstream.
   */
  export let databaseId: number;
  export let entityType: EntityType;
  export let name: string;
  export let localOverride: EditPageRevert | null = null;

  let copyModalOpen = false;
  let downloading = false;

  // Both actions read the saved entity, and a successful copy reloads page data (invalidateAll), which would
  // silently discard unsaved edits. Require the form to be saved or discarded first.
  $: dirtyHint = $isDirty ? 'Save or discard your changes first' : '';

  async function handleDownload() {
    if (downloading || $isDirty) return;
    downloading = true;
    try {
      await downloadBundle(databaseId, entityType, name);
      alertStore.add('success', 'Bundle downloaded');
    } catch (error) {
      alertStore.add('error', error instanceof Error ? error.message : 'Export failed');
    } finally {
      downloading = false;
    }
  }
</script>

<div class="flex flex-wrap items-center justify-end gap-2" data-testid="entity-bundle-actions">
  <RevertToUpstreamAction {databaseId} override={localOverride} on:reverted />
  <Button
    text="Download bundle"
    icon={Download}
    disabled={downloading || !name || $isDirty}
    title={dirtyHint}
    responsive
    hideTextOnMobile
    on:click={handleDownload}
  />
  <Button
    text="Copy to database…"
    icon={Copy}
    disabled={!name || $isDirty}
    title={dirtyHint}
    responsive
    hideTextOnMobile
    on:click={() => {
      if (!$isDirty) copyModalOpen = true;
    }}
  />
</div>

<CopyToDatabaseModal bind:open={copyModalOpen} {databaseId} {entityType} sourceName={name} />
