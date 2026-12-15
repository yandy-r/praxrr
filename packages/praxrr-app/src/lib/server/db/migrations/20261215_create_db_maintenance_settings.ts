import type { Migration } from '../migrations.ts';

/**
 * Migration 20261215: Create db_maintenance_settings table.
 *
 * Singleton (id = 1) settings for the nightly `db.maintenance` job plus the result of its last run
 * (`last_run_result`, JSON). VACUUM is opt-in because it rewrites the whole file and blocks the app
 * while it runs.
 *
 * Also indexes `pcd_ops.superseded_by_op_id`: deleting an op makes SQLite look up its children
 * through that self-reference, which is a full table scan per deleted row without the index.
 *
 * Purely additive; the migration deletes nothing.
 */
export const migration: Migration = {
  version: 20261215,
  name: 'Create db_maintenance_settings table',

  up: `
		CREATE TABLE IF NOT EXISTS db_maintenance_settings (
			id              INTEGER PRIMARY KEY CHECK (id = 1),
			enabled         INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
			retention_days  INTEGER NOT NULL DEFAULT 30 CHECK (retention_days BETWEEN 1 AND 365),
			vacuum_enabled  INTEGER NOT NULL DEFAULT 0 CHECK (vacuum_enabled IN (0, 1)),
			last_run_result TEXT,
			created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
			updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
		);

		INSERT OR IGNORE INTO db_maintenance_settings (id) VALUES (1);

		CREATE INDEX IF NOT EXISTS idx_pcd_ops_superseded_by ON pcd_ops(superseded_by_op_id);
	`,

  down: `
		DROP INDEX IF EXISTS idx_pcd_ops_superseded_by;
		DROP TABLE IF EXISTS db_maintenance_settings;
	`,
};
