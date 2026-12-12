import { db } from '../db.ts';

/**
 * Queries for arr_trash_guide_namespaces.
 *
 * Each (Arr instance, TRaSH source) pair is assigned a 1-based index once; it feeds
 * `getTrashGuideNamespaceSuffix` and is never reassigned. A deleted source's row may be pruned
 * (`prune`); the pruned index is recorded in `arr_trash_guide_namespace_high_water` so allocation
 * never hands it out again.
 */

/** Highest index ever used on the instance: live rows and pruned rows (high-water mark). */
const MAX_INDEX_SQL = `MAX(
	COALESCE((SELECT MAX(namespace_index) FROM arr_trash_guide_namespaces WHERE instance_id = ?), 0),
	COALESCE((SELECT max_index FROM arr_trash_guide_namespace_high_water WHERE instance_id = ?), 0)
)`;

/** A namespace row whose TRaSH source no longer exists. */
export interface OrphanedTrashNamespace {
  sourceId: number;
  namespaceIndex: number;
}
export const arrTrashNamespaceQueries = {
  /** Namespace index for a (instance, source) pair, or null if none was ever assigned. */
  get(instanceId: number, sourceId: number): number | null {
    const row = db.queryFirst<{ namespace_index: number }>(
      'SELECT namespace_index FROM arr_trash_guide_namespaces WHERE instance_id = ? AND source_id = ?',
      instanceId,
      sourceId
    );
    return row?.namespace_index ?? null;
  },

  /**
   * Namespace index for a (instance, source) pair, assigning `MAX + 1` for the instance if absent
   * (`MAX` includes pruned indexes, so they are never reused).
   * Allocation is one INSERT … SELECT statement (atomic). `OR IGNORE` keeps an existing row for this
   * source; if another writer took the computed index for a different source, the next attempt
   * recomputes MAX.
   */
  getOrCreate(instanceId: number, sourceId: number): number {
    for (let attempt = 0; attempt < 3; attempt++) {
      const existing = arrTrashNamespaceQueries.get(instanceId, sourceId);
      if (existing !== null) return existing;

      db.execute(
        `INSERT OR IGNORE INTO arr_trash_guide_namespaces (instance_id, source_id, namespace_index)
				 SELECT ?, ?, ${MAX_INDEX_SQL} + 1`,
        instanceId,
        sourceId,
        instanceId,
        instanceId
      );
    }

    const assigned = arrTrashNamespaceQueries.get(instanceId, sourceId);
    if (assigned === null) {
      throw new Error(`Failed to assign TRaSH namespace index for instance ${instanceId}, source ${sourceId}`);
    }
    return assigned;
  },

  /**
   * Highest index ever assigned on an Arr instance, pruned ones included; 0 when the instance has
   * never been assigned one.
   */
  getMaxIndex(instanceId: number): number {
    const row = db.queryFirst<{ max_index: number | null }>(
      `SELECT ${MAX_INDEX_SQL} AS max_index`,
      instanceId,
      instanceId
    );
    return row?.max_index ?? 0;
  },

  /** Rows on an instance whose TRaSH source has been deleted. */
  listOrphaned(instanceId: number): OrphanedTrashNamespace[] {
    return db.query<OrphanedTrashNamespace>(
      `SELECT source_id AS sourceId, namespace_index AS namespaceIndex
			   FROM arr_trash_guide_namespaces
			  WHERE instance_id = ?
			    AND source_id NOT IN (SELECT id FROM trash_guide_sources)
			  ORDER BY namespace_index`,
      instanceId
    );
  },

  /**
   * Remove an orphaned row and raise the instance's high-water mark to its index, atomically.
   * Deletes only while the row still holds `namespaceIndex` and its source is still absent.
   * Returns true when a row was removed.
   */
  async prune(instanceId: number, sourceId: number, namespaceIndex: number): Promise<boolean> {
    return await db.transaction(() => {
      const removed = db.execute(
        `DELETE FROM arr_trash_guide_namespaces
				  WHERE instance_id = ? AND source_id = ? AND namespace_index = ?
				    AND source_id NOT IN (SELECT id FROM trash_guide_sources)`,
        instanceId,
        sourceId,
        namespaceIndex
      );
      if (removed === 0) return false;
      db.execute(
        `INSERT INTO arr_trash_guide_namespace_high_water (instance_id, max_index) VALUES (?, ?)
				 ON CONFLICT(instance_id) DO UPDATE SET
				   max_index = MAX(max_index, excluded.max_index),
				   updated_at = CURRENT_TIMESTAMP`,
        instanceId,
        namespaceIndex
      );
      return true;
    });
  },
};
