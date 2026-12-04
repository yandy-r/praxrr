/**
 * Public arr sync config types, trigger normalization and profile selection validation.
 */

import type { SectionType } from '$lib/server/sync/types.ts';

// Types
export type SyncTrigger = 'manual' | 'on_pull' | 'on_change' | 'schedule';

export const VALID_TRIGGERS: ReadonlySet<string> = new Set<SyncTrigger>(['manual', 'on_pull', 'on_change', 'schedule']);

export function normalizeTrigger(raw: string | undefined | null): SyncTrigger {
  if (raw && VALID_TRIGGERS.has(raw)) {
    return raw as SyncTrigger;
  }
  return 'manual';
}

export interface ProfileSelection {
  databaseId: number;
  profileName: string;
}

export class InvalidProfileSelectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidProfileSelectionError';
  }
}

/**
 * Validate quality profile selections and dedupe exact (databaseId, profileName) pairs,
 * preserving first-seen order. Profile names are persisted exactly as given (never trimmed).
 */
export function normalizeProfileSelections(selections: readonly unknown[]): ProfileSelection[] {
  const seen = new Set<string>();
  const normalized: ProfileSelection[] = [];

  for (const [index, raw] of selections.entries()) {
    if (typeof raw !== 'object' || raw === null) {
      throw new InvalidProfileSelectionError(`Selection ${index} must be an object`);
    }
    const { databaseId, profileName } = raw as Record<string, unknown>;
    if (typeof databaseId !== 'number' || !Number.isSafeInteger(databaseId) || databaseId <= 0) {
      throw new InvalidProfileSelectionError(`Selection ${index} has an invalid databaseId`);
    }
    if (typeof profileName !== 'string' || profileName.trim() === '') {
      throw new InvalidProfileSelectionError(`Selection ${index} has an empty profileName`);
    }

    const key = JSON.stringify([databaseId, profileName]);
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push({ databaseId, profileName });
  }

  return normalized;
}

export interface SyncConfig {
  trigger: SyncTrigger;
  cron: string | null;
  nextRunAt?: string | null;
  lastSyncedAt?: string | null;
}

export interface QualityProfilesSyncData {
  selections: ProfileSelection[];
  config: SyncConfig;
}

export interface DelayProfilesSyncData {
  databaseId: number | null;
  profileName: string | null;
  trigger: SyncTrigger;
  cron: string | null;
  nextRunAt?: string | null;
  lastSyncedAt?: string | null;
}

export interface MediaManagementSyncData {
  namingDatabaseId: number | null;
  namingConfigName: string | null;
  qualityDefinitionsDatabaseId: number | null;
  qualityDefinitionsConfigName: string | null;
  mediaSettingsDatabaseId: number | null;
  mediaSettingsConfigName: string | null;
  trigger: SyncTrigger;
  cron: string | null;
  nextRunAt?: string | null;
  lastSyncedAt?: string | null;
}

export interface MetadataProfilesSyncData {
  databaseId: number | null;
  profileName: string | null;
  trigger: SyncTrigger;
  cron: string | null;
  nextRunAt?: string | null;
  lastSyncedAt?: string | null;
}

export interface SyncConfigStatus {
  trigger: SyncTrigger;
  cron: string | null;
  nextRunAt: string | null;
  syncStatus: string;
}

/**
 * Opaque, process-local ownership receipt for an all-selected reviewed sync claim.
 *
 * Callers may inspect the exact claimed scope, but only the object returned by
 * `claimReviewedSyncSections` can release or finalize the claim. A structurally identical object is
 * not an ownership credential.
 */
export interface ReviewedSyncClaim {
  readonly instanceId: number;
  readonly sections: readonly SectionType[];
}
