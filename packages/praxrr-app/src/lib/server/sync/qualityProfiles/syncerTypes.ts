/**
 * Shared types and selection/preview-config parsing helpers for the quality profile syncer.
 */

import type { SyncEntityOutcome } from '../types.ts';
import type { ProfileSelection } from '$db/queries/arrSync.ts';
import type { PrunePlanItem } from '../ownership/planPrunes.ts';
import type { SyncArrType } from '../mappings.ts';
import type { TrashNamespaceAssignment } from '../trashSourceProfiles.ts';
import type { SyncPreviewPreparedExecutionContext } from '../preview/types.ts';
import type { PcdCustomFormat } from '../customFormats/transformer.ts';
import type { PcdQualityProfile } from './transformer.ts';
import type { ArrCustomFormat, ArrLanguage, ArrQualityProfilePayload } from '$arr/types.ts';

// Internal types for sync data
export interface ProfileSyncData {
  pcdProfile: PcdQualityProfile;
  referencedFormatNames: string[];
}

export interface QualityProfilesPreviewConfig {
  selections: ProfileSelection[];
}

/** Per-database batch of profiles and CFs to sync. */
export interface DatabaseSyncBatch {
  sourceKind: 'pcd' | 'trash';
  sourceLabel: string;
  databaseId: number;
  suffix: string;
  profiles: ProfileSyncData[];
  customFormats: Map<string, PcdCustomFormat>;
  /** Populated after CF sync: PCD format name (unsuffixed) → arr ID */
  pcdFormatIdMap: Map<string, number>;
  /** TRaSH batches only: the namespace plan entry that produced `suffix`. */
  trashNamespace?: TrashNamespaceAssignment;
}

export interface SyncedProfileSummary {
  name: string;
  action: 'created' | 'updated';
  language: string;
  cutoffFormatScore: number;
  minFormatScore: number;
  formats: { name: string; score: number }[];
}

export interface PreviewComparableCustomFormat extends Record<string, unknown> {
  readonly name: string;
  readonly id?: number;
}

export interface PreviewComparableQualityProfile extends Record<string, unknown> {
  readonly name: string;
  readonly id?: number;
  readonly items?: unknown;
  readonly language?: ArrLanguage;
  readonly upgradeAllowed?: boolean;
  readonly cutoff?: number;
  readonly minFormatScore?: number;
  readonly cutoffFormatScore?: number;
  readonly minUpgradeFormatScore?: number;
  readonly formatItems?: unknown;
}

export interface PreviewFormatIdMapInput {
  readonly arrFormat: {
    readonly name: string;
    readonly id?: number;
  };
}

export interface PreparedCustomFormatWrite {
  readonly pcdName: string;
  readonly payload: ArrCustomFormat;
}

export interface PreparedQualityProfileWrite {
  readonly pcdName: string;
  readonly payload: ArrQualityProfilePayload;
  readonly remoteId: number | null;
}

export interface PreparedQualityProfileBatch {
  readonly sourceKind: DatabaseSyncBatch['sourceKind'];
  readonly sourceLabel: string;
  readonly databaseId: number;
  readonly suffix: string;
  readonly trashNamespace?: TrashNamespaceAssignment;
  readonly customFormats: readonly PreparedCustomFormatWrite[];
  readonly qualityProfiles: readonly PreparedQualityProfileWrite[];
}

export interface QualityProfilePayloadWriteResult {
  readonly remoteId: number | null;
  readonly summary: SyncedProfileSummary | null;
  readonly outcome: SyncEntityOutcome;
}

export interface QualityProfilesPreparedExecutionContext extends SyncPreviewPreparedExecutionContext {
  readonly section: 'qualityProfiles';
  readonly config: QualityProfilesPreviewConfig;
  readonly desired: {
    readonly batches: readonly PreparedQualityProfileBatch[];
  };
  readonly materialPlan: {
    readonly arrType: SyncArrType;
    readonly batchOrder: readonly string[];
    readonly prunes: readonly PrunePlanItem[];
  };
  readonly currentGuards: {
    readonly customFormats: readonly ArrCustomFormat[];
    readonly qualityProfiles: readonly PreviewComparableQualityProfile[];
  };
}

export function mapEntries<K, V>(map: ReadonlyMap<K, V>): readonly (readonly [K, V])[] {
  return [...map.entries()];
}

export function projectBatchEvidence(batch: DatabaseSyncBatch): unknown {
  return {
    sourceKind: batch.sourceKind,
    sourceLabel: batch.sourceLabel,
    databaseId: batch.databaseId,
    suffix: batch.suffix,
    profiles: batch.profiles.map(({ pcdProfile, referencedFormatNames }) => ({
      pcdProfile,
      referencedFormatNames,
    })),
    customFormats: mapEntries(batch.customFormats),
  };
}

export function isQualityProfilesPreparedContext(
  context: Readonly<SyncPreviewPreparedExecutionContext>
): context is Readonly<QualityProfilesPreparedExecutionContext> {
  if (context.section !== 'qualityProfiles') {
    return false;
  }

  const materialPlan = context.materialPlan as Partial<QualityProfilesPreparedExecutionContext['materialPlan']>;
  const desired = context.desired as Partial<QualityProfilesPreparedExecutionContext['desired']>;
  return (
    (materialPlan.arrType === 'radarr' || materialPlan.arrType === 'sonarr' || materialPlan.arrType === 'lidarr') &&
    Array.isArray(materialPlan.batchOrder) &&
    Array.isArray(materialPlan.prunes) &&
    Array.isArray(desired.batches)
  );
}

export function mergePreviewFormatIdMap(
  existingMap: ReadonlyMap<string, number>,
  preparedFormats: readonly PreviewFormatIdMapInput[]
): Map<string, number> {
  const merged = new Map(existingMap);

  for (const prepared of preparedFormats) {
    if (typeof prepared.arrFormat.id !== 'number') {
      continue;
    }

    merged.set(prepared.arrFormat.name, prepared.arrFormat.id);
  }

  return merged;
}

export function parsePositiveInteger(rawValue: unknown): number | null {
  if (typeof rawValue !== 'number') {
    return null;
  }

  return Number.isInteger(rawValue) ? rawValue : null;
}

export function parseQualityProfileSelection(rawValue: unknown): ProfileSelection | null {
  if (!rawValue || typeof rawValue !== 'object' || Array.isArray(rawValue)) {
    return null;
  }

  const value = rawValue as Record<string, unknown>;
  const databaseId = parsePositiveInteger(value.databaseId);
  if (databaseId === null || databaseId <= 0) {
    return null;
  }

  if (typeof value.profileName !== 'string' || value.profileName.trim().length === 0) {
    return null;
  }

  return { databaseId, profileName: value.profileName };
}

export function parseQualityProfileSelectionArray(rawSelections: unknown): ProfileSelection[] | null {
  if (!Array.isArray(rawSelections)) {
    return null;
  }

  const parsedSelections: ProfileSelection[] = [];
  for (const rawSelection of rawSelections) {
    const selection = parseQualityProfileSelection(rawSelection);
    if (!selection) {
      continue;
    }

    parsedSelections.push(selection);
  }

  return parsedSelections;
}

export function parseQualityProfileSelectionMap(rawSelections: unknown): ProfileSelection[] | null {
  if (!rawSelections || typeof rawSelections !== 'object' || Array.isArray(rawSelections)) {
    return null;
  }

  const parsedSelections: ProfileSelection[] = [];
  for (const [rawDatabaseId, rawProfiles] of Object.entries(rawSelections as Record<string, unknown>)) {
    const databaseId = parseInt(rawDatabaseId, 10);
    if (!Number.isInteger(databaseId) || databaseId <= 0) {
      continue;
    }

    if (!rawProfiles || typeof rawProfiles !== 'object' || Array.isArray(rawProfiles)) {
      continue;
    }

    for (const [profileName, isSelected] of Object.entries(rawProfiles as Record<string, unknown>)) {
      if (isSelected === true) {
        parsedSelections.push({ databaseId, profileName });
      }
    }
  }

  return parsedSelections;
}

export function parseQualityProfilesPreviewConfig(rawConfig: unknown): QualityProfilesPreviewConfig | null {
  if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
    return null;
  }

  const root = rawConfig as Record<string, unknown>;
  const source = 'selections' in root ? root.selections : rawConfig;

  const selections = Array.isArray(source)
    ? parseQualityProfileSelectionArray(source)
    : parseQualityProfileSelectionMap(source);

  if (selections === null) {
    return null;
  }

  return {
    selections,
  };
}
