import { arrSyncQueries } from '$db/queries/arrSync.ts';
import type { SectionType } from '$lib/server/sync/types.ts';
import { logger } from '$logger/logger.ts';
import type { SyncPreviewPreparedExecutionContext } from '$sync/preview/types.ts';
import type { SyncPreviewSection } from '$sync/syncHistory/types.ts';

function addPositiveDatabaseId(ids: Set<number>, databaseId: unknown): void {
  if (typeof databaseId !== 'number' || !Number.isFinite(databaseId) || databaseId <= 0) {
    return;
  }
  ids.add(databaseId);
}

function collectQualityProfileIds(
  instanceId: number,
  ids: Set<number>,
  onError: (error: unknown, section: string) => void
): void {
  try {
    const quality = arrSyncQueries.getQualityProfilesSync(instanceId);
    if (!quality || !Array.isArray(quality.selections)) {
      return;
    }

    for (const sel of quality.selections) {
      addPositiveDatabaseId(ids, sel?.databaseId);
    }
  } catch (error) {
    onError(error, 'qualityProfiles');
  }
}

function collectDelayProfileIds(
  instanceId: number,
  ids: Set<number>,
  onError: (error: unknown, section: string) => void
): void {
  try {
    const delay = arrSyncQueries.getDelayProfilesSync(instanceId);
    addPositiveDatabaseId(ids, delay?.databaseId);
  } catch (error) {
    onError(error, 'delayProfiles');
  }
}

function collectMediaManagementDatabaseIds(
  instanceId: number,
  ids: Set<number>,
  onError: (error: unknown, section: string) => void
): void {
  try {
    const media = arrSyncQueries.getMediaManagementSync(instanceId);
    addPositiveDatabaseId(ids, media?.namingDatabaseId);
    addPositiveDatabaseId(ids, media?.qualityDefinitionsDatabaseId);
    addPositiveDatabaseId(ids, media?.mediaSettingsDatabaseId);
  } catch (error) {
    onError(error, 'mediaManagement');
  }
}

function collectMetadataProfileIds(
  instanceId: number,
  ids: Set<number>,
  onError: (error: unknown, section: string) => void
): void {
  try {
    const metadata = arrSyncQueries.getMetadataProfilesSync(instanceId);
    addPositiveDatabaseId(ids, metadata?.databaseId);
  } catch (error) {
    onError(error, 'metadataProfiles');
  }
}

export function collectSnapshotDatabaseIds(instanceId: number, sections: readonly SectionType[]): number[] {
  const ids = new Set<number>();
  const handleSectionError = (error: unknown, section: string): void => {
    const details =
      error instanceof Error ? { message: error.message, stack: error.stack } : { message: String(error) };
    logger.warn('Failed to collect pre-sync snapshot database IDs for sync section', {
      source: 'ArrSyncJob',
      meta: {
        section,
        instanceId,
        ...details,
      },
    });
  };

  if (sections.includes('qualityProfiles')) {
    collectQualityProfileIds(instanceId, ids, handleSectionError);
  }

  if (sections.includes('delayProfiles')) {
    collectDelayProfileIds(instanceId, ids, handleSectionError);
  }

  if (sections.includes('mediaManagement')) {
    collectMediaManagementDatabaseIds(instanceId, ids, handleSectionError);
  }

  if (sections.includes('metadataProfiles')) {
    collectMetadataProfileIds(instanceId, ids, handleSectionError);
  }

  return [...ids];
}

export const __testOnly = {
  collectSnapshotDatabaseIds,
};

export function collectReviewedSnapshotDatabaseIds(
  contexts: Readonly<Partial<Record<SyncPreviewSection, SyncPreviewPreparedExecutionContext>>>,
  sections: readonly SyncPreviewSection[]
): number[] {
  const ids = new Set<number>();
  const add = (value: unknown): void => addPositiveDatabaseId(ids, value);

  for (const section of sections) {
    const config = contexts[section]?.config;
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      continue;
    }
    const value = config as Record<string, unknown>;
    if (section === 'qualityProfiles' && Array.isArray(value.selections)) {
      for (const selection of value.selections) {
        if (selection && typeof selection === 'object') {
          add((selection as Record<string, unknown>).databaseId);
        }
      }
    } else if (section === 'delayProfiles' || section === 'metadataProfiles') {
      add(value.databaseId);
    } else if (section === 'mediaManagement') {
      add(value.namingDatabaseId);
      add(value.qualityDefinitionsDatabaseId);
      add(value.mediaSettingsDatabaseId);
    }
  }

  return [...ids];
}
