import type { Migration } from '../migrations.ts';

/**
 * Migration 20261218: Extend pcd_snapshots.trigger CHECK to allow 'override_revert'.
 *
 * Reverting a local override, or undoing the latest local action, now captures a snapshot first.
 * SQLite cannot alter a CHECK, so the table is rebuilt and every row is copied.
 *
 * Two things a plain create/copy/drop/rename would lose:
 * - `pcd_rollbacks` references this table with ON DELETE SET NULL. Migrations run in a transaction
 *   with `foreign_keys = ON`, where DROP TABLE deletes the rows first and so clears every rollback's
 *   snapshot links. The links are saved before the drop and put back after the rename.
 * - The AUTOINCREMENT high-water mark restarts at the highest copied id. `timeline_annotations` refers
 *   to snapshots by bare id, so reusing a deleted snapshot's id would attach its note to a new one.
 *
 * `down` restores the old CHECK, which cannot hold the new value, so those rows become 'rollback'
 * (the other capture taken before ops are rewound).
 */
function rebuildSql(allowedTriggers: string, triggerExpression: string): string {
  return `
		CREATE TEMP TABLE pcd_rollback_links AS
		SELECT id, snapshot_id, pre_rollback_snapshot_id FROM pcd_rollbacks;

		CREATE TABLE pcd_snapshots_new (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			database_id INTEGER NOT NULL,
			type TEXT NOT NULL CHECK (type IN ('auto', 'manual')),
			"trigger" TEXT NOT NULL CHECK ("trigger" IN (${allowedTriggers})),
			description TEXT,
			ops_sequence_max_id INTEGER NOT NULL,
			ops_count_base INTEGER NOT NULL DEFAULT 0,
			ops_count_user INTEGER NOT NULL DEFAULT 0,
			cache_state_hash TEXT,
			published_op_ids TEXT,
			target_instance_ids TEXT,
			created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
			FOREIGN KEY (database_id) REFERENCES database_instances(id) ON DELETE CASCADE
		);

		INSERT INTO pcd_snapshots_new (
			id, database_id, type, "trigger", description,
			ops_sequence_max_id, ops_count_base, ops_count_user,
			cache_state_hash, published_op_ids, target_instance_ids, created_at
		)
		SELECT
			id, database_id, type, ${triggerExpression}, description,
			ops_sequence_max_id, ops_count_base, ops_count_user,
			cache_state_hash, published_op_ids, target_instance_ids, created_at
		FROM pcd_snapshots;

		DELETE FROM sqlite_sequence WHERE name = 'pcd_snapshots_new';
		INSERT INTO sqlite_sequence (name, seq)
		SELECT 'pcd_snapshots_new', seq FROM sqlite_sequence WHERE name = 'pcd_snapshots';

		DROP TABLE pcd_snapshots;

		ALTER TABLE pcd_snapshots_new RENAME TO pcd_snapshots;

		CREATE INDEX idx_pcd_snapshots_database_created
			ON pcd_snapshots(database_id, created_at DESC);

		CREATE INDEX idx_pcd_snapshots_database_type
			ON pcd_snapshots(database_id, type);

		UPDATE pcd_rollbacks
		SET snapshot_id = links.snapshot_id,
			pre_rollback_snapshot_id = links.pre_rollback_snapshot_id
		FROM temp.pcd_rollback_links AS links
		WHERE links.id = pcd_rollbacks.id;

		DROP TABLE temp.pcd_rollback_links;
	`;
}

export const migration: Migration = {
  version: 20261218,
  name: 'Extend pcd_snapshots trigger with override_revert',

  up: rebuildSql(`'pull', 'sync', 'manual', 'rollback', 'override_revert'`, '"trigger"'),

  down: rebuildSql(
    `'pull', 'sync', 'manual', 'rollback'`,
    `CASE WHEN "trigger" = 'override_revert' THEN 'rollback' ELSE "trigger" END`
  ),
};
