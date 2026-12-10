<script lang="ts">
  import Modal from '#ui/modal/Modal.svelte';
  import { resolveSyncSectionLabel } from '#shared/narration/templates.ts';
  import type { DriftDetailResponse } from '#sync/drift/responses.ts';
  import type { SyncPreviewSection } from '#sync/preview/types.ts';

  export let showAutoConfirm: boolean;
  export let savingPolicy: boolean;
  export let detail: DriftDetailResponse | null;
  export let policySections: SyncPreviewSection[];
</script>

<Modal
  open={showAutoConfirm}
  header="Enable auto-remediation?"
  confirmText="Enable auto mode"
  confirmDisabled={savingPolicy}
  loading={savingPolicy}
  on:confirm
  on:cancel={() => (showAutoConfirm = false)}
>
  <div slot="body" class="space-y-3 text-sm text-neutral-600 dark:text-neutral-400">
    <p>
      Praxrr will automatically reconcile drift on <strong>{detail?.instanceName ?? 'this instance'}</strong> for:
      <strong>{policySections.map(resolveSyncSectionLabel).join(', ')}</strong>.
    </p>
    <p>
      Each run goes through a reviewed preview and is recorded in sync history. Auto mode never deletes, skips
      acknowledged or snoozed drift, and holds for a human when Canary gating applies.
    </p>
  </div>
</Modal>
