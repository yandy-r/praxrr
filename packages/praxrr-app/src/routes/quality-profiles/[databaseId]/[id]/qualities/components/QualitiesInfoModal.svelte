<script lang="ts">
  import InfoModal from '#ui/modal/InfoModal.svelte';

  export let open = false;
</script>

<InfoModal bind:open header="Qualities">
  <div class="space-y-4 text-sm text-neutral-600 dark:text-neutral-400">
    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Qualities</div>
      <div class="mt-1">
        Define the order, grouping, and configuration of qualities. In previous versions, only enabled qualities were
        tracked. The new system stores all qualities (enabled and disabled) to maintain proper ordering across your
        entire quality profile. Missing qualities supported by this profile's Arr apps are appended as disabled; none
        are added when no target Arr app can be determined.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Reordering</div>
      <div class="mt-1">
        Drag and drop qualities to change their priority. Higher positions indicate higher preference. The order
        determines which quality will be selected when multiple options are available.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Creating Groups</div>
      <div class="mt-1">
        On desktop, hold Ctrl (or Cmd on Mac) while dragging a quality onto another quality to create a group. Groups
        allow multiple qualities to be treated as equal priority. You can also drag a quality onto an existing group to
        add it to that group. On mobile, use the Create Group button in the header.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Group Names</div>
      <div class="mt-1">
        Click on a group name to edit it. Groups automatically get a default name when created, but you can customize
        this to better describe the qualities it contains.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Collapsing Groups</div>
      <div class="mt-1">
        Click the X button on a group to break it apart into individual qualities. The qualities will maintain their
        enabled state and position.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Enabled/Disabled</div>
      <div class="mt-1">
        The blue checkbox indicates whether a quality is enabled. Click anywhere on the quality row or the checkbox
        itself to toggle. Disabled qualities are still tracked for ordering purposes but won't be used for downloads.
      </div>
    </div>

    <div>
      <div class="font-medium text-neutral-900 dark:text-neutral-100">Upgrade Until</div>
      <div class="mt-1">
        The green arrow checkbox marks a quality as the "upgrade until" threshold. Only one quality can have this flag
        at a time. When a file reaches this quality level, the system will stop looking for upgrades. This quality must
        be enabled.
      </div>
    </div>
  </div>
</InfoModal>
