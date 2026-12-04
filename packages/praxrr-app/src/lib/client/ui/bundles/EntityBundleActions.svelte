<script lang="ts">
  import { alertStore } from '$alerts/store';
  import Button from '$ui/button/Button.svelte';
  import CopyToDatabaseModal from './CopyToDatabaseModal.svelte';
  import { downloadBundle } from '$lib/client/bundles/api.ts';
  import type { EntityType } from '$shared/pcd/portable.ts';
  import { Copy, Download } from 'lucide-svelte';

  /** Bundle export/copy actions for a single PCD entity edit page (same wiring as the list-row actions). */
  export let databaseId: number;
  export let entityType: EntityType;
  export let name: string;

  let copyModalOpen = false;
  let downloading = false;

  async function handleDownload() {
    if (downloading) return;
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
  <Button
    text="Download bundle"
    icon={Download}
    disabled={downloading || !name}
    responsive
    hideTextOnMobile
    on:click={handleDownload}
  />
  <Button
    text="Copy to database…"
    icon={Copy}
    disabled={!name}
    responsive
    hideTextOnMobile
    on:click={() => (copyModalOpen = true)}
  />
</div>

<CopyToDatabaseModal bind:open={copyModalOpen} {databaseId} {entityType} sourceName={name} />
