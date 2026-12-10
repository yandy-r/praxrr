import type { QualityProfileTableRow } from '#shared/pcd/display.ts';
import type { TrashGuideSourceArrType } from '#shared/trashguide/types.ts';
import type { TrashGuideSyncTrigger } from '#shared/trashguide/types.ts';

export type UnifiedSourceType = 'pcd' | 'trash';

export interface DatabaseWithProfiles {
  id: number;
  name: string;
  qualityProfiles: QualityProfileTableRow[];
}

export interface TrashGuideQualityProfileSource {
  sourceId: number;
  sourceName: string;
  sourceArrType: TrashGuideSourceArrType;
  config: {
    trigger: TrashGuideSyncTrigger;
    cron: string | null;
  } | null;
  selectedQualityProfiles: string[];
  availableQualityProfiles: string[];
}

export interface UnifiedSourceOption {
  key: string;
  label: string;
  sourceType: UnifiedSourceType;
  sourceName: string;
  sourceArrType: TrashGuideSourceArrType | null;
}

export interface UnifiedProfileOption {
  key: string;
  profileName: string;
  sourceKey: string;
  sourceType: UnifiedSourceType;
  sourceName: string;
  sourceArrType: TrashGuideSourceArrType | null;
  databaseId: number | null;
  trashSourceId: number | null;
}

export const DEFAULT_CRON = '0 * * * *';
export const PROFILE_PAGE_SIZE = 25;

export function normalizeProfileName(value: string): string | null {
  const normalized = value.trim();
  if (!normalized) {
    return null;
  }

  return normalized;
}

export function getAllProfilesForTrashSource(source: TrashGuideQualityProfileSource): string[] {
  const names = new Set<string>();

  for (const profileName of source.availableQualityProfiles) {
    const normalized = normalizeProfileName(profileName);
    if (normalized) {
      names.add(normalized);
    }
  }

  for (const profileName of source.selectedQualityProfiles) {
    const normalized = normalizeProfileName(profileName);
    if (normalized) {
      names.add(normalized);
    }
  }

  return [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

export function buildTrashGuideStateKey(sources: TrashGuideQualityProfileSource[]): string {
  return JSON.stringify(
    sources
      .map((source) => ({
        sourceId: source.sourceId,
        selectedQualityProfiles: source.selectedQualityProfiles
          .map((profileName) => normalizeProfileName(profileName))
          .filter((profileName): profileName is string => Boolean(profileName))
          .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })),
        availableQualityProfiles: getAllProfilesForTrashSource(source),
      }))
      .sort((a, b) => a.sourceId - b.sourceId)
  );
}

export function buildCurrentState(
  selectedProfileKeys: Set<string>,
  trigger: 'manual' | 'on_pull' | 'on_change' | 'schedule',
  cron: string,
  trashState: Record<number, Record<string, boolean>>,
  sources: TrashGuideQualityProfileSource[]
): string {
  const trashGuideSnapshot = sources
    .map((source) => {
      const sourceState = trashState[source.sourceId] ?? {};
      const selectedQualityProfiles = Object.entries(sourceState)
        .filter(([, selected]) => selected)
        .map(([profileName]) => profileName)
        .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

      return {
        sourceId: source.sourceId,
        trigger: source.config?.trigger ?? 'manual',
        cron: source.config?.cron ?? null,
        selectedQualityProfiles,
      };
    })
    .sort((a, b) => a.sourceId - b.sourceId);

  return JSON.stringify({
    selectedProfiles: [...selectedProfileKeys].sort(),
    syncTrigger: trigger,
    cronExpression: cron,
    trashGuide: trashGuideSnapshot,
  });
}

export function buildServerTrashGuideState(
  sources: TrashGuideQualityProfileSource[]
): Record<number, Record<string, boolean>> {
  const nextState: Record<number, Record<string, boolean>> = {};
  for (const source of sources) {
    const selected = new Set(
      source.selectedQualityProfiles
        .map((profileName) => normalizeProfileName(profileName))
        .filter((profileName): profileName is string => Boolean(profileName))
    );
    nextState[source.sourceId] = {};
    for (const profileName of getAllProfilesForTrashSource(source)) {
      nextState[source.sourceId][profileName] = selected.has(profileName);
    }
  }
  return nextState;
}

/** Keep the user's unsaved choices; only add profiles (and sources) the server newly reports. */
export function mergeNewTrashGuideProfiles(
  current: Record<number, Record<string, boolean>>,
  server: Record<number, Record<string, boolean>>
): Record<number, Record<string, boolean>> {
  const merged: Record<number, Record<string, boolean>> = {};
  for (const [sourceId, serverProfiles] of Object.entries(server)) {
    merged[Number(sourceId)] = { ...serverProfiles, ...(current[Number(sourceId)] ?? {}) };
  }
  return merged;
}
