import type { Migration } from '../migrations.ts';

/**
 * Migration 044: Add conflict_strategy to database_instances
 *
 * Controls how user op conflicts are handled by default.
 */

export const migration: Migration = {
  version: 44,
  name: 'Add conflict_strategy to database_instances',

  up: `
		ALTER TABLE database_instances
		ADD COLUMN conflict_strategy TEXT NOT NULL DEFAULT 'override'
			CHECK (conflict_strategy IN ('override', 'align', 'ask'));
	`,

  // DROP COLUMN, not a DROP TABLE + rebuild: the runner wraps down() in a transaction, where
  // PRAGMA foreign_keys cannot be turned off, so dropping database_instances would cascade-delete
  // pcd_ops, pcd_op_history and every other child row (YAN-1620).
  down: `
		ALTER TABLE database_instances DROP COLUMN conflict_strategy;
	`,
};
