import { trashGuideEntityCacheQueries } from '$db/queries/trashGuideEntityCache.ts';
import type { TrashGuideSyncSelectionInput } from '$db/queries/trashGuideSync.ts';

export function buildTrashGuideAvailableSelections(sourceId: number, selectedQualityProfiles: string[]): string[] {
  const names = new Set<string>();
  const cachedProfiles = trashGuideEntityCacheQueries.getBySourceAndType(sourceId, 'quality_profile');
  for (const profile of cachedProfiles) {
    const normalized = profile.name.trim();
    if (normalized.length > 0) {
      names.add(normalized);
    }
  }

  for (const selected of selectedQualityProfiles) {
    const normalized = selected.trim();
    if (normalized.length > 0) {
      names.add(normalized);
    }
  }

  return [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

export function parseSourceIdFromForm(value: FormDataEntryValue | null): { value: number } | { error: string } {
  if (typeof value !== 'string' || !value.trim()) {
    return { error: 'sourceId is required' };
  }

  const sourceId = Number.parseInt(value, 10);
  if (!Number.isInteger(sourceId) || sourceId <= 0) {
    return { error: 'Invalid sourceId' };
  }

  return { value: sourceId };
}

export function parseTrashGuideSelectionsFromForm(
  value: FormDataEntryValue | null
): { value: TrashGuideSyncSelectionInput[] } | { error: string } {
  if (value === null || value === '') {
    return { value: [] };
  }

  if (typeof value !== 'string') {
    return { error: 'selections must be a JSON string array' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return { error: 'selections must be valid JSON' };
  }

  if (!Array.isArray(parsed)) {
    return { error: 'selections must be an array' };
  }

  const selections: TrashGuideSyncSelectionInput[] = [];
  for (let i = 0; i < parsed.length; i += 1) {
    const item = parsed[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { error: `selections[${i}] must be an object` };
    }

    const row = item as Record<string, unknown>;
    if (typeof row.sectionType !== 'string') {
      return { error: `selections[${i}].sectionType must be a string` };
    }

    if (typeof row.itemName !== 'string') {
      return { error: `selections[${i}].itemName must be a string` };
    }

    selections.push({
      sectionType: row.sectionType as TrashGuideSyncSelectionInput['sectionType'],
      itemName: row.itemName,
    });
  }

  return { value: selections };
}
