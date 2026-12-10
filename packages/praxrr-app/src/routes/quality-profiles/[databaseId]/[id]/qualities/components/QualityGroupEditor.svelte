<script lang="ts">
  import GroupModal from './GroupModal.svelte';
  import { buildGroupModalItems, type GroupModalMode, type OrderedItem } from '../qualitiesGroupModal.ts';

  export let mainBucket: OrderedItem[];
  export let updateMainBucket: (newBucket: OrderedItem[]) => void;

  let editingGroupIndex: number | null = null;

  // Group creation modal state
  let showGroupModal = false;
  let groupModalMode: GroupModalMode = 'create';
  let groupNameInput = '';
  let selectedGroupNames = new Set<string>();

  $: groupModalItems = buildGroupModalItems(mainBucket, groupModalMode, editingGroupIndex);
  $: groupNameValid = groupNameInput.trim().length > 0;
  $: canSaveGroup = selectedGroupNames.size >= 2 && groupNameValid;
  $: groupModalTitle = groupModalMode === 'edit' ? 'Edit Group' : 'Create Group';
  $: groupModalConfirmText = groupModalMode === 'edit' ? 'Save Group' : 'Create Group';
  $: groupModalDescription =
    groupModalMode === 'edit'
      ? 'Select at least two qualities for this group. Groups share the same priority.'
      : 'Select at least two qualities to combine into a group. Groups share the same priority.';

  export function openCreateGroupModal() {
    groupModalMode = 'create';
    editingGroupIndex = null;
    groupNameInput = '';
    selectedGroupNames = new Set();
    showGroupModal = true;
  }

  export function openEditGroupModal(item: OrderedItem, index: number) {
    if (item.type !== 'group') return;
    groupModalMode = 'edit';
    editingGroupIndex = index;
    groupNameInput = item.name;
    selectedGroupNames = new Set(item.members?.map((member) => member.name) ?? []);
    showGroupModal = true;
  }

  function closeGroupModal() {
    showGroupModal = false;
    groupModalMode = 'create';
    editingGroupIndex = null;
    groupNameInput = '';
    selectedGroupNames = new Set();
  }

  function toggleGroupSelection(name: string) {
    if (selectedGroupNames.has(name)) {
      selectedGroupNames.delete(name);
    } else {
      selectedGroupNames.add(name);
    }
    selectedGroupNames = selectedGroupNames;
  }

  function handleGroupModalConfirm() {
    if (!canSaveGroup) return;
    if (groupModalMode === 'create') {
      createGroup();
      return;
    }
    updateGroup();
  }

  function createGroup() {
    const selectedItems = groupModalItems.filter((item) => selectedGroupNames.has(item.name));
    if (selectedItems.length < 2) return;

    const insertIndex = mainBucket.findIndex((item) => item.type === 'quality' && selectedGroupNames.has(item.name));
    if (insertIndex === -1) return;

    const groupName = groupNameInput.trim();
    if (!groupName) return;

    const newGroup: OrderedItem = {
      type: 'group',
      name: groupName,
      position: insertIndex,
      enabled: true,
      upgradeUntil: selectedItems.some((item) => item.upgradeUntil),
      members: selectedItems.map((item) => ({ name: item.name })),
    };

    const newBucket = mainBucket.filter((item) => !(item.type === 'quality' && selectedGroupNames.has(item.name)));
    newBucket.splice(insertIndex, 0, newGroup);

    newBucket.forEach((item, index) => {
      item.position = index;
    });

    updateMainBucket(newBucket);
    closeGroupModal();
  }

  function updateGroup() {
    if (editingGroupIndex === null) return;

    const group = mainBucket[editingGroupIndex];
    if (!group || group.type !== 'group') return;

    const selectedItems = groupModalItems.filter((item) => selectedGroupNames.has(item.name));
    if (selectedItems.length < 2) return;

    const groupName = groupNameInput.trim();
    if (!groupName) return;

    const selectedNames = new Set(selectedItems.map((item) => item.name));
    const previousMembers = group.members?.map((member) => member.name) ?? [];
    const removedMembers = previousMembers.filter((name) => !selectedNames.has(name));

    const updatedGroup: OrderedItem = {
      ...group,
      name: groupName,
      upgradeUntil: group.upgradeUntil || selectedItems.some((item) => item.upgradeUntil),
      members: selectedItems.map((item) => ({ name: item.name })),
    };

    const newBucket = mainBucket.filter((item) => {
      if (item === group) return true;
      if (item.type === 'quality' && selectedNames.has(item.name)) return false;
      return true;
    });

    const groupIndex = newBucket.indexOf(group);
    if (groupIndex === -1) return;

    newBucket[groupIndex] = updatedGroup;

    if (removedMembers.length > 0) {
      const restoredItems: OrderedItem[] = removedMembers.map((name, index) => ({
        type: 'quality' as const,
        name,
        position: groupIndex + 1 + index,
        enabled: group.enabled,
        upgradeUntil: false,
      }));
      newBucket.splice(groupIndex + 1, 0, ...restoredItems);
    }

    newBucket.forEach((item, index) => {
      item.position = index;
    });

    updateMainBucket(newBucket);
    closeGroupModal();
  }
</script>

<GroupModal
  open={showGroupModal}
  title={groupModalTitle}
  confirmText={groupModalConfirmText}
  confirmDisabled={!canSaveGroup}
  description={groupModalDescription}
  items={groupModalItems}
  selectedNames={selectedGroupNames}
  bind:groupName={groupNameInput}
  on:confirm={handleGroupModalConfirm}
  on:cancel={closeGroupModal}
  on:toggle={(event) => toggleGroupSelection(event.detail.name)}
/>
