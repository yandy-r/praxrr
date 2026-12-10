/**
 * Pure types and helpers for the Arr sync configuration editor (`SyncConfigEditor.svelte`).
 */
import type { SyncPreviewSummary } from '#sync/preview/types.ts';

export type SyncPreviewSection = 'qualityProfiles' | 'delayProfiles' | 'mediaManagement' | 'metadataProfiles';

export type SyncSectionActions = {
  saveSection: () => Promise<boolean>;
  syncSection: () => Promise<void>;
};

export type SyncPreviewRouteState = {
  previewId: string | null;
  status: 'idle' | 'generating' | 'error' | 'ready';
  summary: SyncPreviewSummary | null;
  error: string | null;
  recoveryAction: string | null;
};

export const EMPTY_PREVIEW_SUMMARY: SyncPreviewSummary = {
  totalCreates: 0,
  totalUpdates: 0,
  totalDeletes: 0,
  totalUnchanged: 0,
};

// Initialize state from loaded sync data
export function buildProfileState(
  selections: { databaseId: number; profileName: string }[]
): Record<number, Record<string, boolean>> {
  const state: Record<number, Record<string, boolean>> = {};
  for (const sel of selections) {
    state[sel.databaseId] ??= Object.create(null);
    state[sel.databaseId][sel.profileName] = true;
  }
  return state;
}

export function parsePreviewSummary(value: unknown): SyncPreviewSummary | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const candidate = value as Partial<SyncPreviewSummary>;
  if (
    typeof candidate.totalCreates !== 'number' ||
    typeof candidate.totalUpdates !== 'number' ||
    typeof candidate.totalDeletes !== 'number' ||
    typeof candidate.totalUnchanged !== 'number'
  ) {
    return null;
  }

  return {
    totalCreates: candidate.totalCreates,
    totalUpdates: candidate.totalUpdates,
    totalDeletes: candidate.totalDeletes,
    totalUnchanged: candidate.totalUnchanged,
  };
}
