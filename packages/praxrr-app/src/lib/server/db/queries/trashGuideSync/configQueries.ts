import { db } from '../../db.ts';
import { GENERIC_SYNC_ERROR_TEXT, toSafeSyncErrorText } from '#sync/syncHistoryFailure.ts';
import {
  assertScope,
  replaceSelections,
  rowToConfig,
  toDbBoolean,
  triggerPlaceholders,
  upsertConfig,
} from './helpers.ts';
import type {
  TrashGuideSyncConfig,
  TrashGuideSyncConfigInput,
  TrashGuideSyncConfigRow,
  TrashGuideSyncStateInput,
} from './types.ts';

/** Config read/write and sync-status lifecycle queries for `trash_guide_sync_config`. */
export const trashGuideSyncConfigQueries = {
  /**
   * Get a single config row for an instance/source pair.
   */
  getConfig(instanceId: number, sourceId: number): TrashGuideSyncConfig | undefined {
    const row = db.queryFirst<TrashGuideSyncConfigRow>(
      `SELECT tgsync.instance_id,
              tgsync.source_id,
              tgsync.trigger,
              tgsync.cron,
              tgsync.next_run_at,
              tgsync.sync_status,
              tgsync.last_error,
              tgsync.last_synced_at,
              tgsync.should_sync,
              ai.type AS instance_type,
              s.arr_type AS source_arr_type
         FROM trash_guide_sync_config tgsync
         JOIN arr_instances ai ON ai.id = tgsync.instance_id
         JOIN trash_guide_sources s ON s.id = tgsync.source_id
        WHERE tgsync.instance_id = ?
          AND tgsync.source_id = ?
          AND ai.type = s.arr_type`,
      instanceId,
      sourceId
    );

    return row ? rowToConfig(row) : undefined;
  },

  /**
   * Save or replace a TRaSH sync config row.
   */
  saveConfig(input: TrashGuideSyncConfigInput): void {
    assertScope(input.instanceId, input.sourceId);
    upsertConfig(input);
  },

  /**
   * Save source config + selections in a single transaction.
   */
  saveState(input: TrashGuideSyncStateInput): void {
    assertScope(input.instanceId, input.sourceId);

    db.beginTransaction();
    try {
      upsertConfig(input);
      replaceSelections(input.instanceId, input.sourceId, input.selections);
      db.commit();
    } catch (error) {
      db.rollback();
      throw error;
    }
  },

  /**
   * Set should_sync for one config row.
   */
  setShouldSync(instanceId: number, sourceId: number, shouldSync: boolean): void {
    assertScope(instanceId, sourceId);

    db.execute(
      'UPDATE trash_guide_sync_config SET should_sync = ? WHERE instance_id = ? AND source_id = ?',
      toDbBoolean(shouldSync),
      instanceId,
      sourceId
    );
  },

  /**
   * Mark all configs for one source as pending and set should_sync.
   */
  setStatusPendingBySource(sourceId: number): number {
    return db.execute(
      "UPDATE trash_guide_sync_config SET sync_status = 'pending', should_sync = 1 WHERE source_id = ?",
      sourceId
    );
  },

  /**
   * Atomically claim a sync row.
   */
  claimSync(instanceId: number, sourceId: number): boolean {
    assertScope(instanceId, sourceId);

    const result = db.execute(
      "UPDATE trash_guide_sync_config SET sync_status = 'in_progress' WHERE instance_id = ? AND source_id = ? AND sync_status = 'pending'",
      instanceId,
      sourceId
    );
    return result > 0;
  },

  completeSync(instanceId: number, sourceId: number): void {
    assertScope(instanceId, sourceId);

    db.execute(
      "UPDATE trash_guide_sync_config SET sync_status = 'idle', should_sync = 0, last_error = NULL, last_synced_at = ? WHERE instance_id = ? AND source_id = ?",
      new Date().toISOString(),
      instanceId,
      sourceId
    );
  },

  failSync(instanceId: number, sourceId: number, error: string): void {
    assertScope(instanceId, sourceId);

    db.execute(
      "UPDATE trash_guide_sync_config SET sync_status = 'failed', should_sync = 0, last_error = ? WHERE instance_id = ? AND source_id = ?",
      toSafeSyncErrorText(error) ?? GENERIC_SYNC_ERROR_TEXT,
      instanceId,
      sourceId
    );
  },

  /**
   * Get all scheduled configs.
   */
  getScheduledConfigs(): TrashGuideSyncConfig[] {
    return db
      .query<TrashGuideSyncConfigRow>(
        `SELECT tgsync.instance_id,
                tgsync.source_id,
                tgsync.trigger,
                tgsync.cron,
                tgsync.next_run_at,
                tgsync.sync_status,
                tgsync.last_error,
                tgsync.last_synced_at,
                tgsync.should_sync,
                ai.type AS instance_type,
                s.arr_type AS source_arr_type
           FROM trash_guide_sync_config tgsync
           JOIN arr_instances ai ON ai.id = tgsync.instance_id
           JOIN trash_guide_sources s ON s.id = tgsync.source_id
          WHERE tgsync.trigger = 'schedule'
            AND ai.type = s.arr_type`
      )
      .map(rowToConfig);
  },

  /**
   * Return instance IDs for all sources that match a trigger.
   */
  getInstanceIdsForTrigger(trigger: 'on_pull' | 'on_change'): number[] {
    const triggers = trigger === 'on_change' ? ['on_pull', 'on_change'] : ['on_pull'];
    const placeholders = triggerPlaceholders(triggers);

    const rows = db.query<{ instance_id: number }>(
      `SELECT instance_id
       FROM trash_guide_sync_config
       WHERE trigger IN (${placeholders})
       GROUP BY instance_id`,
      ...triggers
    );

    return rows.map((row) => row.instance_id);
  },
};
