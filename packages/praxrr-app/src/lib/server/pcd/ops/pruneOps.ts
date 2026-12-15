/**
 * Prune of inactive `pcd_ops` rows, run by the `db.maintenance` job.
 *
 * Ops are otherwise append-only: rollback replays a snapshot's manifest by op id and undo
 * reactivates superseded user ops. So a row goes only when nothing can bring it back:
 *
 * - its state is `dropped` or `superseded` (never `orphaned`: export batch repair republishes those)
 * - it last changed before both the retention cutoff and the oldest restorable snapshot
 * - no snapshot manifest lists it
 * - it is not linked through `superseded_by_op_id` to a row that stays (see `selectPrunableOpIds`)
 *
 * Deleting an op cascades to its `pcd_op_history` rows.
 */

import { db } from '#db/db.ts';
import { pcdSnapshotQueries } from '#db/queries/pcdSnapshots.ts';

export interface OpLink {
  readonly id: number;
  readonly origin: 'base' | 'user';
  readonly supersededByOpId: number | null;
}

/**
 * Narrow `candidateIds` to the ops that can go without breaking a kept op:
 *
 * - The op a kept row points at stays, because the self-reference has no ON DELETE action.
 * - A user op replaced by a kept op stays, because undoing the kept op reactivates it. This runs
 *   the whole way down the chain, since each undo can be followed by another. Base ops have no undo.
 */
export function selectPrunableOpIds(ops: readonly OpLink[], candidateIds: ReadonlySet<number>): number[] {
  const prunable = new Set(candidateIds);
  const opsReplacedBy = new Map<number, OpLink[]>();
  for (const op of ops) {
    if (op.supersededByOpId === null) continue;
    const replaced = opsReplacedBy.get(op.supersededByOpId);
    if (replaced) replaced.push(op);
    else opsReplacedBy.set(op.supersededByOpId, [op]);
  }
  const byId = new Map(ops.map((op) => [op.id, op]));

  const kept = ops.filter((op) => !prunable.has(op.id));
  for (let op = kept.pop(); op; op = kept.pop()) {
    const linked = (opsReplacedBy.get(op.id) ?? []).filter((replaced) => replaced.origin === 'user');
    const replacement = op.supersededByOpId === null ? undefined : byId.get(op.supersededByOpId);
    if (replacement) linked.push(replacement);
    for (const other of linked) {
      if (prunable.delete(other.id)) kept.push(other);
    }
  }
  return [...prunable];
}

/**
 * Delete the prunable ops of one database. Fully synchronous; the caller must hold the database's
 * writer lock (`pcd/core/databaseLock.ts`) so no import or revert is holding a snapshot of these rows.
 * Returns the number of ops deleted.
 */
export function pruneInactiveOps(databaseId: number, retentionDays: number): number {
  const candidates = db.query<{ id: number }>(
    `SELECT id FROM pcd_ops
		WHERE database_id = ?
			AND state IN ('dropped', 'superseded')
			AND datetime(updated_at) < datetime('now', '-' || ? || ' days')
			AND datetime(updated_at) < COALESCE(
				(SELECT MIN(datetime(created_at)) FROM pcd_snapshots
				 WHERE database_id = ? AND published_op_ids IS NOT NULL),
				datetime('now')
			)`,
    databaseId,
    retentionDays,
    databaseId
  );
  if (candidates.length === 0) return 0;

  const candidateIds = new Set(candidates.map((row) => row.id));
  for (const opId of pcdSnapshotQueries.listManifestOpIds(databaseId)) {
    candidateIds.delete(opId);
  }

  const ops = db.query<OpLink>(
    'SELECT id, origin, superseded_by_op_id AS supersededByOpId FROM pcd_ops WHERE database_id = ?',
    databaseId
  );
  const prunable = selectPrunableOpIds(ops, candidateIds);
  if (prunable.length === 0) return 0;

  // One statement, so rows that reference each other can go together.
  return db.execute(
    'DELETE FROM pcd_ops WHERE database_id = ? AND id IN (SELECT value FROM json_each(?))',
    databaseId,
    JSON.stringify(prunable)
  );
}
