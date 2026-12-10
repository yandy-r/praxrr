<script lang="ts">
  import Modal from '#ui/modal/Modal.svelte';
  import { ENTITY_TYPE_LABELS, entityKey, type EntityRef, type RevertTarget } from '../overridesDisplay.ts';

  export let revertTarget: RevertTarget | null;
  export let reverting: boolean;
  export let groupEntities: EntityRef[];
</script>

<Modal
  open={revertTarget !== null}
  header={revertTarget?.cascadeGroup ? 'Revert group together' : 'Revert local overrides'}
  confirmText={revertTarget?.cascadeGroup ? 'Revert group together' : 'Revert'}
  cancelText="Cancel"
  confirmDanger
  loading={reverting}
  on:confirm
  on:cancel
>
  <div slot="body" class="space-y-2 text-sm text-neutral-600 dark:text-neutral-400">
    {#if revertTarget}
      {#if revertTarget.cascadeGroup}
        <p>These operations are grouped with operations on other entities, so they can only be reverted together.</p>
        {#if groupEntities.length > 0}
          <ul class="list-disc space-y-1 pl-5">
            {#each groupEntities as entity (entityKey(entity))}
              <li>
                {ENTITY_TYPE_LABELS[entity.entityType] ?? entity.entityType} — {entity.name}{#if entity.arrType}
                  ({entity.arrType}){/if}
              </li>
            {/each}
          </ul>
        {/if}
        <p>Reverting the group will drop the local operations for all of these entities.</p>
      {:else if revertTarget.opIds}
        <p>
          Revert {revertTarget.opIds.length} selected operation{revertTarget.opIds.length === 1 ? '' : 's'} for "{revertTarget
            .entity.name}"? The remaining local operations stay in place.
        </p>
      {:else}
        <p>
          Revert all local operations for "{revertTarget.entity.name}"? The entity will match upstream again{#if revertTarget.entity.kind === 'created'}
            and will be removed, since it was created locally{/if}{#if revertTarget.entity.kind === 'deleted'}
            and will be restored from upstream{/if}.
        </p>
      {/if}
    {/if}
  </div>
</Modal>
