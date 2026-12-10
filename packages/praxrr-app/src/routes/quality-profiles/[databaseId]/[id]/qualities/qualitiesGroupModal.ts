/**
 * Pure helpers for the qualities editor group modal.
 */

import type { PageData } from './$types';

export type OrderedItem = PageData['qualities']['orderedItems'][number];

export type GroupModalMode = 'create' | 'edit';

export type GroupModalItem = {
  name: string;
  enabled: boolean;
  upgradeUntil: boolean;
};

export function buildGroupModalItems(
  items: OrderedItem[],
  mode: GroupModalMode,
  editIndex: number | null
): GroupModalItem[] {
  const available = items
    .filter((item) => item.type === 'quality')
    .map((item) => ({
      name: item.name,
      enabled: item.enabled,
      upgradeUntil: item.upgradeUntil,
    }));

  if (mode !== 'edit' || editIndex === null) {
    return available;
  }

  const group = items[editIndex];
  if (!group || group.type !== 'group' || !group.members) {
    return available;
  }

  const memberNames = group.members.map((member) => member.name);
  const memberItems = memberNames.map((name) => ({
    name,
    enabled: group.enabled,
    upgradeUntil: false,
  }));

  const availableItems = available.filter((item) => !memberNames.includes(item.name));

  return [...memberItems, ...availableItems];
}
