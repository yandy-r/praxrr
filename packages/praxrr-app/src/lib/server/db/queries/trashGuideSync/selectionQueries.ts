import { db } from '../../db.ts';
import { assertScope, replaceSelections, rowToSelection } from './helpers.ts';
import type { TrashGuideSyncSelection, TrashGuideSyncSelectionInput, TrashGuideSyncSelectionRow } from './types.ts';

/** Instance-wide selection read for `trash_guide_sync_selections`. */
export const trashGuideSyncInstanceSelectionQueries = {
  /**
   * Get all TRaSH sync selections for an instance.
   */
  getSelectionsByInstance(instanceId: number): TrashGuideSyncSelection[] {
    return db
      .query<TrashGuideSyncSelectionRow>(
        `SELECT tgs.instance_id,
                tgs.source_id,
                tgs.section_type,
                tgs.item_name,
                ai.type AS instance_type,
                s.arr_type AS source_arr_type
           FROM trash_guide_sync_selections tgs
           JOIN arr_instances ai ON ai.id = tgs.instance_id
           JOIN trash_guide_sources s ON s.id = tgs.source_id
          WHERE tgs.instance_id = ?
            AND ai.type = s.arr_type`,
        instanceId
      )
      .map(rowToSelection);
  },
};

/** Instance/source-scoped selection read and replace for `trash_guide_sync_selections`. */
export const trashGuideSyncSelectionQueries = {
  /**
   * Get all selections for an instance/source pair.
   */
  getSelections(instanceId: number, sourceId: number): TrashGuideSyncSelection[] {
    assertScope(instanceId, sourceId);

    return db
      .query<TrashGuideSyncSelectionRow>(
        `SELECT tgs.instance_id,
                tgs.source_id,
                tgs.section_type,
                tgs.item_name,
                ai.type AS instance_type,
                s.arr_type AS source_arr_type
           FROM trash_guide_sync_selections tgs
           JOIN arr_instances ai ON ai.id = tgs.instance_id
           JOIN trash_guide_sources s ON s.id = tgs.source_id
          WHERE tgs.instance_id = ?
            AND tgs.source_id = ?
            AND ai.type = s.arr_type`,
        instanceId,
        sourceId
      )
      .map(rowToSelection);
  },

  /**
   * Replace all selections for an instance/source pair.
   */
  setSelections(instanceId: number, sourceId: number, selections: TrashGuideSyncSelectionInput[]): void {
    assertScope(instanceId, sourceId);

    db.beginTransaction();
    try {
      replaceSelections(instanceId, sourceId, selections);
      db.commit();
    } catch (error) {
      db.rollback();
      throw error;
    }
  },
};
