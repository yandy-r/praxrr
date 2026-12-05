/**
 * Reviewed sync claim bookkeeping: claim, release, complete and fail only the section rows
 * owned by one reviewed request.
 */

import { db } from '../db.ts';
import { GENERIC_SYNC_ERROR_TEXT, toSafeSyncErrorText } from '$sync/syncHistoryFailure.ts';
import type { SectionType } from '$lib/server/sync/types.ts';
import type { ReviewedSyncClaim } from './arrSyncTypes.ts';

export type SyncStatus = 'idle' | 'pending' | 'in_progress' | 'failed';

export interface ReviewedSyncClaimRecord {
  readonly claim: ReviewedSyncClaim;
  readonly instanceId: number;
  readonly sections: readonly SectionType[];
  readonly previousStatuses: ReadonlyMap<SectionType, SyncStatus>;
  /**
   * Sections that received an ordinary pending trigger while this claim held them. Kept in memory
   * like the claim itself: a restart drops every claim and startup recovery turns `in_progress`
   * rows back into `pending`, so nothing is lost.
   */
  readonly rerunRequested: Set<SectionType>;
}

export interface ReviewedSyncSectionConfig {
  readonly table: string;
  readonly instanceScopeSql: string;
}

export const REVIEWED_SYNC_SECTION_ORDER: readonly SectionType[] = [
  'qualityProfiles',
  'delayProfiles',
  'mediaManagement',
  'metadataProfiles',
];

export const REVIEWED_SYNC_SECTION_CONFIG: Record<SectionType, ReviewedSyncSectionConfig> = {
  qualityProfiles: {
    table: 'arr_sync_quality_profiles_config',
    instanceScopeSql: 'instance_id = ?',
  },
  delayProfiles: {
    table: 'arr_sync_delay_profiles_config',
    instanceScopeSql: 'instance_id = ?',
  },
  mediaManagement: {
    table: 'arr_sync_media_management',
    instanceScopeSql: 'instance_id = ?',
  },
  metadataProfiles: {
    table: 'arr_sync_metadata_profiles_config',
    instanceScopeSql: "instance_id = ? AND instance_id IN (SELECT id FROM arr_instances WHERE type = 'lidarr')",
  },
};

export const reviewedSyncClaimRecords = new WeakMap<ReviewedSyncClaim, ReviewedSyncClaimRecord>();
export const reviewedSyncClaimRows = new Map<string, ReviewedSyncClaimRecord>();

export class ReviewedSyncClaimConflict extends Error {}

export function reviewedSyncRowKey(instanceId: number, section: SectionType): string {
  return `${instanceId}:${section}`;
}

export function normalizeReviewedSyncSections(sections: readonly SectionType[]): readonly SectionType[] {
  const requested = new Set(sections);
  const normalized = REVIEWED_SYNC_SECTION_ORDER.filter((section) => requested.has(section));

  if (normalized.length !== requested.size) {
    throw new Error('Reviewed sync claim contains an unknown section');
  }

  if (normalized.length === 0) {
    throw new Error('Reviewed sync claim requires at least one section');
  }

  return Object.freeze(normalized);
}

export function isSyncStatus(value: string): value is SyncStatus {
  return value === 'idle' || value === 'pending' || value === 'in_progress' || value === 'failed';
}

export function runReviewedSyncSavepoint<T>(operation: () => T): T {
  db.exec('SAVEPOINT reviewed_sync_claim');
  try {
    const result = operation();
    db.exec('RELEASE SAVEPOINT reviewed_sync_claim');
    return result;
  } catch (error) {
    db.exec('ROLLBACK TO SAVEPOINT reviewed_sync_claim');
    db.exec('RELEASE SAVEPOINT reviewed_sync_claim');
    throw error;
  }
}

export function getReviewedSyncClaimRecord(claim: ReviewedSyncClaim): ReviewedSyncClaimRecord | null {
  const record = reviewedSyncClaimRecords.get(claim);
  if (!record) {
    return null;
  }

  const ownsEveryRow = record.sections.every(
    (section) => reviewedSyncClaimRows.get(reviewedSyncRowKey(record.instanceId, section)) === record
  );
  return ownsEveryRow ? record : null;
}

export function isReviewedSyncRowOwned(instanceId: number, section: SectionType): boolean {
  return reviewedSyncClaimRows.has(reviewedSyncRowKey(instanceId, section));
}

/**
 * Record that an ordinary pending trigger arrived for a row held by a reviewed claim. The row stays
 * `in_progress`; finalizing the claim turns it into `pending` so the trigger is not lost.
 */
export function requestReviewedSyncRerun(instanceId: number, section: SectionType): void {
  reviewedSyncClaimRows.get(reviewedSyncRowKey(instanceId, section))?.rerunRequested.add(section);
}

export function forgetReviewedSyncClaim(record: ReviewedSyncClaimRecord): void {
  reviewedSyncClaimRecords.delete(record.claim);
  for (const section of record.sections) {
    const key = reviewedSyncRowKey(record.instanceId, section);
    if (reviewedSyncClaimRows.get(key) === record) {
      reviewedSyncClaimRows.delete(key);
    }
  }
}

export function claimReviewedSyncSections(
  instanceId: number,
  requestedSections: readonly SectionType[]
): ReviewedSyncClaim | null {
  if (!Number.isInteger(instanceId) || instanceId <= 0) {
    throw new Error('Reviewed sync claim requires a positive instance ID');
  }

  const sections = normalizeReviewedSyncSections(requestedSections);
  const previousStatuses = new Map<SectionType, SyncStatus>();

  try {
    runReviewedSyncSavepoint(() => {
      for (const section of sections) {
        const sectionConfig = REVIEWED_SYNC_SECTION_CONFIG[section];
        const row = db.queryFirst<{ sync_status: string }>(
          `SELECT sync_status FROM ${sectionConfig.table} WHERE ${sectionConfig.instanceScopeSql}`,
          instanceId
        );

        if (!row || !isSyncStatus(row.sync_status) || row.sync_status === 'in_progress') {
          throw new ReviewedSyncClaimConflict();
        }

        const previousStatus = row.sync_status;
        const updated = db.execute(
          `UPDATE ${sectionConfig.table}
SET sync_status = 'in_progress'
WHERE ${sectionConfig.instanceScopeSql} AND sync_status = ?`,
          instanceId,
          previousStatus
        );
        if (updated !== 1) {
          throw new ReviewedSyncClaimConflict();
        }

        previousStatuses.set(section, previousStatus);
      }
    });
  } catch (error) {
    if (error instanceof ReviewedSyncClaimConflict) {
      return null;
    }
    throw error;
  }

  const claim = Object.freeze({ instanceId, sections });
  const record: ReviewedSyncClaimRecord = {
    claim,
    instanceId,
    sections,
    previousStatuses,
    rerunRequested: new Set<SectionType>(),
  };
  reviewedSyncClaimRecords.set(claim, record);
  for (const section of sections) {
    reviewedSyncClaimRows.set(reviewedSyncRowKey(instanceId, section), record);
  }
  return claim;
}

export type ReviewedSyncFinalizeMode = 'release' | 'complete' | 'fail';

export function finalizeReviewedSyncSections(
  claim: ReviewedSyncClaim,
  mode: ReviewedSyncFinalizeMode,
  errorMessage?: string
): boolean {
  const record = getReviewedSyncClaimRecord(claim);
  if (!record) {
    return false;
  }

  try {
    runReviewedSyncSavepoint(() => {
      const completedAt = new Date().toISOString();
      for (const section of record.sections) {
        const sectionConfig = REVIEWED_SYNC_SECTION_CONFIG[section];
        const previousStatus = record.previousStatuses.get(section);
        if (!previousStatus) {
          throw new ReviewedSyncClaimConflict();
        }

        // A trigger raised during the claim wins over the mode's own end state.
        const rerun = record.rerunRequested.has(section);
        let updated: number;
        if (mode === 'release') {
          updated = db.execute(
            `UPDATE ${sectionConfig.table}
SET sync_status = ?
WHERE ${sectionConfig.instanceScopeSql} AND sync_status = 'in_progress'`,
            rerun ? 'pending' : previousStatus,
            record.instanceId
          );
        } else if (mode === 'complete') {
          updated = db.execute(
            `UPDATE ${sectionConfig.table}
SET sync_status = ?,
    last_error = NULL,
    last_synced_at = ?
WHERE ${sectionConfig.instanceScopeSql} AND sync_status = 'in_progress'`,
            rerun ? 'pending' : 'idle',
            completedAt,
            record.instanceId
          );
        } else {
          updated = db.execute(
            `UPDATE ${sectionConfig.table}
SET sync_status = ?,
    last_error = ?
WHERE ${sectionConfig.instanceScopeSql} AND sync_status = 'in_progress'`,
            rerun ? 'pending' : 'failed',
            toSafeSyncErrorText(errorMessage) ?? GENERIC_SYNC_ERROR_TEXT,
            record.instanceId
          );
        }

        if (updated !== 1) {
          throw new ReviewedSyncClaimConflict();
        }
      }
    });
  } catch (error) {
    if (error instanceof ReviewedSyncClaimConflict) {
      return false;
    }
    throw error;
  }

  forgetReviewedSyncClaim(record);
  return true;
}
