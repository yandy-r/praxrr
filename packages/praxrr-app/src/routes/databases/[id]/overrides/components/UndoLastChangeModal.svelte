<script lang="ts">
  import Modal from '#ui/modal/Modal.svelte';

  export let undoOpen: boolean;
  export let undoing: boolean;
  export let undoEntityNames: string;
</script>

<Modal
  open={undoOpen}
  header="Undo last change"
  confirmText="Undo"
  cancelText="Cancel"
  confirmDanger
  loading={undoing}
  on:confirm
  on:cancel
>
  <div slot="body" class="space-y-2 text-sm text-neutral-600 dark:text-neutral-400">
    <p>
      Undo the most recent local change{#if undoEntityNames}
        affecting {undoEntityNames}{/if}? This can't be redone except by editing again.
    </p>
  </div>
</Modal>
