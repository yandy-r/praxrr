/**
 * Arr sync status queries: should-sync flags, next-run scheduling, claims, completion,
 * failure, pending status, recovery, status reads and trigger lookups.
 */

import { db } from '../db.ts';
import { GENERIC_SYNC_ERROR_TEXT, toSafeSyncErrorText } from '$sync/syncHistoryFailure.ts';
import type { ArrType } from '$shared/pcd/types.ts';
import { type SyncTrigger, normalizeTrigger, type SyncConfigStatus, type ReviewedSyncClaim } from './arrSyncTypes.ts';
import {
  reviewedSyncClaimRows,
  isReviewedSyncRowOwned,
  claimReviewedSyncSections,
  finalizeReviewedSyncSections,
} from './arrSyncReviewedClaims.ts';
import type { ConfigStatusRow } from './arrSyncSelectionHelpers.ts';

export const arrSyncStatusQueries = {
  /**
   * Set should_sync flag for quality profiles
   */
  setQualityProfilesShouldSync(instanceId: number, shouldSync: boolean): void {
    db.execute(
      'UPDATE arr_sync_quality_profiles_config SET should_sync = ? WHERE instance_id = ?',
      shouldSync ? 1 : 0,
      instanceId
    );
  },

  /**
   * Set should_sync flag for delay profiles
   */
  setDelayProfilesShouldSync(instanceId: number, shouldSync: boolean): void {
    db.execute(
      'UPDATE arr_sync_delay_profiles_config SET should_sync = ? WHERE instance_id = ?',
      shouldSync ? 1 : 0,
      instanceId
    );
  },

  /**
   * Set should_sync flag for media management
   */
  setMediaManagementShouldSync(instanceId: number, shouldSync: boolean): void {
    db.execute(
      'UPDATE arr_sync_media_management SET should_sync = ? WHERE instance_id = ?',
      shouldSync ? 1 : 0,
      instanceId
    );
  },

  setMetadataProfilesShouldSync(instanceId: number, shouldSync: boolean): void {
    db.execute(
      `UPDATE arr_sync_metadata_profiles_config
			 SET should_sync = ?
			 WHERE instance_id = ?
			 AND instance_id IN (SELECT id FROM arr_instances WHERE type = 'lidarr')`,
      shouldSync ? 1 : 0,
      instanceId
    );
  },

  /**
   * Update next_run_at for a quality profiles config
   */
  setQualityProfilesNextRunAt(instanceId: number, nextRunAt: string | null): void {
    db.execute(
      'UPDATE arr_sync_quality_profiles_config SET next_run_at = ? WHERE instance_id = ?',
      nextRunAt,
      instanceId
    );
  },

  /**
   * Update next_run_at for a delay profiles config
   */
  setDelayProfilesNextRunAt(instanceId: number, nextRunAt: string | null): void {
    db.execute(
      'UPDATE arr_sync_delay_profiles_config SET next_run_at = ? WHERE instance_id = ?',
      nextRunAt,
      instanceId
    );
  },

  /**
   * Update next_run_at for a media management config
   */
  setMediaManagementNextRunAt(instanceId: number, nextRunAt: string | null): void {
    db.execute('UPDATE arr_sync_media_management SET next_run_at = ? WHERE instance_id = ?', nextRunAt, instanceId);
  },

  setMetadataProfilesNextRunAt(instanceId: number, nextRunAt: string | null): void {
    db.execute(
      `UPDATE arr_sync_metadata_profiles_config
			 SET next_run_at = ?
			 WHERE instance_id = ?
			 AND instance_id IN (SELECT id FROM arr_instances WHERE type = 'lidarr')`,
      nextRunAt,
      instanceId
    );
  },

  /**
   * Atomically claim a sync for processing
   * Returns true if claim succeeded (status was 'pending' and is now 'in_progress')
   */
  claimQualityProfilesSync(instanceId: number): boolean {
    const result = db.execute(
      "UPDATE arr_sync_quality_profiles_config SET sync_status = 'in_progress' WHERE instance_id = ? AND sync_status = 'pending'",
      instanceId
    );
    return result > 0;
  },

  claimDelayProfilesSync(instanceId: number): boolean {
    const result = db.execute(
      "UPDATE arr_sync_delay_profiles_config SET sync_status = 'in_progress' WHERE instance_id = ? AND sync_status = 'pending'",
      instanceId
    );
    return result > 0;
  },

  claimMediaManagementSync(instanceId: number): boolean {
    const result = db.execute(
      "UPDATE arr_sync_media_management SET sync_status = 'in_progress' WHERE instance_id = ? AND sync_status = 'pending'",
      instanceId
    );
    return result > 0;
  },

  claimMetadataProfilesSync(instanceId: number): boolean {
    const result = db.execute(
      `UPDATE arr_sync_metadata_profiles_config
			 SET sync_status = 'in_progress'
			 WHERE instance_id = ?
			 AND sync_status = 'pending'
			 AND instance_id IN (SELECT id FROM arr_instances WHERE type = 'lidarr')`,
      instanceId
    );
    return result > 0;
  },

  /**
   * Atomically claim every selected section for reviewed execution.
   *
   * Unlike ordinary claims this transitions directly from the row's current non-active state. If
   * any selected row is absent or already active, all earlier transitions are rolled back. The
   * returned object is an identity-checked ownership receipt required by every reviewed terminal
   * operation.
   */
  claimReviewedSyncSections,

  /** Restore only the rows owned by this reviewed request to their pre-claim state. */
  releaseReviewedSyncSections(claim: ReviewedSyncClaim): boolean {
    return finalizeReviewedSyncSections(claim, 'release');
  },

  /** Complete only the rows owned by this reviewed request. */
  completeReviewedSyncSections(claim: ReviewedSyncClaim): boolean {
    return finalizeReviewedSyncSections(claim, 'complete');
  },

  /** Fail only the rows owned by this reviewed request. */
  failReviewedSyncSections(claim: ReviewedSyncClaim, error: string): boolean {
    return finalizeReviewedSyncSections(claim, 'fail', error);
  },

  /**
   * Mark sync as completed successfully
   */
  completeQualityProfilesSync(instanceId: number): void {
    if (isReviewedSyncRowOwned(instanceId, 'qualityProfiles')) return;
    db.execute(
      "UPDATE arr_sync_quality_profiles_config SET sync_status = 'idle', should_sync = 0, last_error = NULL, last_synced_at = ? WHERE instance_id = ?",
      new Date().toISOString(),
      instanceId
    );
  },

  completeDelayProfilesSync(instanceId: number): void {
    if (isReviewedSyncRowOwned(instanceId, 'delayProfiles')) return;
    db.execute(
      "UPDATE arr_sync_delay_profiles_config SET sync_status = 'idle', should_sync = 0, last_error = NULL, last_synced_at = ? WHERE instance_id = ?",
      new Date().toISOString(),
      instanceId
    );
  },

  completeMediaManagementSync(instanceId: number): void {
    if (isReviewedSyncRowOwned(instanceId, 'mediaManagement')) return;
    db.execute(
      "UPDATE arr_sync_media_management SET sync_status = 'idle', should_sync = 0, last_error = NULL, last_synced_at = ? WHERE instance_id = ?",
      new Date().toISOString(),
      instanceId
    );
  },

  completeMetadataProfilesSync(instanceId: number): void {
    if (isReviewedSyncRowOwned(instanceId, 'metadataProfiles')) return;
    db.execute(
      `UPDATE arr_sync_metadata_profiles_config
			 SET sync_status = 'idle', should_sync = 0, last_error = NULL, last_synced_at = ?
			 WHERE instance_id = ?
			 AND instance_id IN (SELECT id FROM arr_instances WHERE type = 'lidarr')`,
      new Date().toISOString(),
      instanceId
    );
  },

  /**
   * Mark sync as failed
   */
  failQualityProfilesSync(instanceId: number, error: string): void {
    if (isReviewedSyncRowOwned(instanceId, 'qualityProfiles')) return;
    db.execute(
      "UPDATE arr_sync_quality_profiles_config SET sync_status = 'failed', should_sync = 0, last_error = ? WHERE instance_id = ?",
      toSafeSyncErrorText(error) ?? GENERIC_SYNC_ERROR_TEXT,
      instanceId
    );
  },

  failDelayProfilesSync(instanceId: number, error: string): void {
    if (isReviewedSyncRowOwned(instanceId, 'delayProfiles')) return;
    db.execute(
      "UPDATE arr_sync_delay_profiles_config SET sync_status = 'failed', should_sync = 0, last_error = ? WHERE instance_id = ?",
      toSafeSyncErrorText(error) ?? GENERIC_SYNC_ERROR_TEXT,
      instanceId
    );
  },

  failMediaManagementSync(instanceId: number, error: string): void {
    if (isReviewedSyncRowOwned(instanceId, 'mediaManagement')) return;
    db.execute(
      "UPDATE arr_sync_media_management SET sync_status = 'failed', should_sync = 0, last_error = ? WHERE instance_id = ?",
      toSafeSyncErrorText(error) ?? GENERIC_SYNC_ERROR_TEXT,
      instanceId
    );
  },

  failMetadataProfilesSync(instanceId: number, error: string): void {
    if (isReviewedSyncRowOwned(instanceId, 'metadataProfiles')) return;
    db.execute(
      `UPDATE arr_sync_metadata_profiles_config
			 SET sync_status = 'failed', should_sync = 0, last_error = ?
			 WHERE instance_id = ?
			 AND instance_id IN (SELECT id FROM arr_instances WHERE type = 'lidarr')`,
      toSafeSyncErrorText(error) ?? GENERIC_SYNC_ERROR_TEXT,
      instanceId
    );
  },

  /**
   * Set sync status to pending (used by sync triggers)
   */
  setQualityProfilesStatusPending(instanceId: number): void {
    db.execute(
      `UPDATE arr_sync_quality_profiles_config
			 SET sync_status = CASE WHEN sync_status = 'in_progress' THEN 'in_progress' ELSE 'pending' END,
			     should_sync = 1
			 WHERE instance_id = ?`,
      instanceId
    );
  },

  setDelayProfilesStatusPending(instanceId: number): void {
    db.execute(
      `UPDATE arr_sync_delay_profiles_config
			 SET sync_status = CASE WHEN sync_status = 'in_progress' THEN 'in_progress' ELSE 'pending' END,
			     should_sync = 1
			 WHERE instance_id = ?`,
      instanceId
    );
  },

  setMediaManagementStatusPending(instanceId: number): void {
    db.execute(
      `UPDATE arr_sync_media_management
			 SET sync_status = CASE WHEN sync_status = 'in_progress' THEN 'in_progress' ELSE 'pending' END,
			     should_sync = 1
			 WHERE instance_id = ?`,
      instanceId
    );
  },

  setMetadataProfilesStatusPending(instanceId: number): void {
    db.execute(
      `UPDATE arr_sync_metadata_profiles_config
			 SET sync_status = CASE WHEN sync_status = 'in_progress' THEN 'in_progress' ELSE 'pending' END,
			     should_sync = 1
			 WHERE instance_id = ?
			 AND instance_id IN (SELECT id FROM arr_instances WHERE type = 'lidarr')`,
      instanceId
    );
  },

  /**
   * Reset any in_progress syncs back to pending (for startup recovery)
   */
  recoverInterruptedSyncs(): number {
    reviewedSyncClaimRows.clear();
    let count = 0;
    count += db.execute(
      "UPDATE arr_sync_quality_profiles_config SET sync_status = 'pending' WHERE sync_status = 'in_progress'"
    );
    count += db.execute(
      "UPDATE arr_sync_delay_profiles_config SET sync_status = 'pending' WHERE sync_status = 'in_progress'"
    );
    count += db.execute(
      "UPDATE arr_sync_media_management SET sync_status = 'pending' WHERE sync_status = 'in_progress'"
    );
    count += db.execute(
      `UPDATE arr_sync_metadata_profiles_config
			 SET sync_status = 'pending'
			 WHERE sync_status = 'in_progress'
			 AND instance_id IN (SELECT id FROM arr_instances WHERE type = 'lidarr')`
    );
    return count;
  },

  getSyncConfigStatus(instanceId: number): {
    qualityProfiles: SyncConfigStatus;
    delayProfiles: SyncConfigStatus;
    mediaManagement: SyncConfigStatus;
    metadataProfiles: SyncConfigStatus;
  } {
    const qp = db.queryFirst<ConfigStatusRow>(
      'SELECT trigger, cron, next_run_at, sync_status FROM arr_sync_quality_profiles_config WHERE instance_id = ?',
      instanceId
    );
    const dp = db.queryFirst<ConfigStatusRow>(
      'SELECT trigger, cron, next_run_at, sync_status FROM arr_sync_delay_profiles_config WHERE instance_id = ?',
      instanceId
    );
    const mm = db.queryFirst<ConfigStatusRow>(
      'SELECT trigger, cron, next_run_at, sync_status FROM arr_sync_media_management WHERE instance_id = ?',
      instanceId
    );
    const mp = db.queryFirst<ConfigStatusRow>(
      `SELECT amp.trigger, amp.cron, amp.next_run_at, amp.sync_status
			 FROM arr_sync_metadata_profiles_config amp
			 JOIN arr_instances ai ON ai.id = amp.instance_id
			 WHERE amp.instance_id = ? AND ai.type = 'lidarr'`,
      instanceId
    );

    return {
      qualityProfiles: {
        trigger: normalizeTrigger(qp?.trigger),
        cron: qp?.cron ?? null,
        nextRunAt: qp?.next_run_at ?? null,
        syncStatus: qp?.sync_status ?? 'idle',
      },
      delayProfiles: {
        trigger: normalizeTrigger(dp?.trigger),
        cron: dp?.cron ?? null,
        nextRunAt: dp?.next_run_at ?? null,
        syncStatus: dp?.sync_status ?? 'idle',
      },
      mediaManagement: {
        trigger: normalizeTrigger(mm?.trigger),
        cron: mm?.cron ?? null,
        nextRunAt: mm?.next_run_at ?? null,
        syncStatus: mm?.sync_status ?? 'idle',
      },
      metadataProfiles: {
        trigger: normalizeTrigger(mp?.trigger),
        cron: mp?.cron ?? null,
        nextRunAt: mp?.next_run_at ?? null,
        syncStatus: mp?.sync_status ?? 'idle',
      },
    };
  },

  getNextScheduledRunAt(instanceId: number): string | null {
    const rows = db.query<{ next_run_at: string | null }>(
      `SELECT next_run_at FROM arr_sync_quality_profiles_config WHERE instance_id = ? AND trigger = 'schedule'
			 UNION ALL
			 SELECT next_run_at FROM arr_sync_delay_profiles_config WHERE instance_id = ? AND trigger = 'schedule'
			 UNION ALL
			 SELECT next_run_at FROM arr_sync_media_management WHERE instance_id = ? AND trigger = 'schedule'
			 UNION ALL
			 SELECT amp.next_run_at
			 FROM arr_sync_metadata_profiles_config amp
			 JOIN arr_instances ai ON ai.id = amp.instance_id
			 WHERE amp.instance_id = ? AND amp.trigger = 'schedule' AND ai.type = 'lidarr'`,
      instanceId,
      instanceId,
      instanceId,
      instanceId
    );

    const candidates = rows.map((row) => row.next_run_at).filter((value): value is string => !!value);

    if (candidates.length === 0) return null;

    return candidates.reduce((earliest, current) => (new Date(current) < new Date(earliest) ? current : earliest));
  },

  getInstanceIdsForTrigger(trigger: SyncTrigger, arrType?: ArrType): number[] {
    const triggers = trigger === 'on_change' ? ['on_pull', 'on_change'] : [trigger];
    const placeholders = triggers.map(() => '?').join(', ');

    if (arrType === undefined) {
      const rows = db.query<{ instance_id: number }>(
        `SELECT instance_id FROM arr_sync_quality_profiles_config WHERE trigger IN (${placeholders})
			 UNION
			 SELECT instance_id FROM arr_sync_delay_profiles_config WHERE trigger IN (${placeholders})
			 UNION
			 SELECT instance_id FROM arr_sync_media_management WHERE trigger IN (${placeholders})
			 UNION
			 SELECT amp.instance_id
			 FROM arr_sync_metadata_profiles_config amp
			 JOIN arr_instances ai ON ai.id = amp.instance_id
			 WHERE amp.trigger IN (${placeholders}) AND ai.type = 'lidarr'`,
        ...triggers,
        ...triggers,
        ...triggers,
        ...triggers
      );

      return rows.map((row) => row.instance_id);
    }

    const rows = db.query<{ instance_id: number }>(
      `SELECT instance_id
       FROM arr_sync_quality_profiles_config
       WHERE trigger IN (${placeholders})
         AND instance_id IN (SELECT id FROM arr_instances WHERE type = ?)
       UNION
       SELECT instance_id
       FROM arr_sync_delay_profiles_config
       WHERE trigger IN (${placeholders})
         AND instance_id IN (SELECT id FROM arr_instances WHERE type = ?)
       UNION
       SELECT instance_id
       FROM arr_sync_media_management
       WHERE trigger IN (${placeholders})
         AND instance_id IN (SELECT id FROM arr_instances WHERE type = ?)
       UNION
       SELECT amp.instance_id
       FROM arr_sync_metadata_profiles_config amp
       JOIN arr_instances ai ON ai.id = amp.instance_id
       WHERE amp.trigger IN (${placeholders})
         AND ai.type = ?`,
      ...triggers,
      arrType,
      ...triggers,
      arrType,
      ...triggers,
      arrType,
      ...triggers,
      arrType
    );

    return rows.map((row) => row.instance_id);
  },
};
