import type { Migration } from '../migrations.ts';

/**
 * Migration 043: Add git_user_name and git_user_email to database_instances
 *
 * Stores per-database Git identity for commit authoring.
 */

export const migration: Migration = {
  version: 43,
  name: 'Add git_user_name and git_user_email to database_instances',

  up: `
		ALTER TABLE database_instances
		ADD COLUMN git_user_name TEXT;

		ALTER TABLE database_instances
		ADD COLUMN git_user_email TEXT;
	`,

  // DROP COLUMN, not a DROP TABLE + rebuild: the runner wraps down() in a transaction, where
  // PRAGMA foreign_keys cannot be turned off, so dropping database_instances would cascade-delete
  // pcd_ops, pcd_op_history and every other child row (YAN-1620).
  down: `
		ALTER TABLE database_instances DROP COLUMN git_user_email;

		ALTER TABLE database_instances DROP COLUMN git_user_name;
	`,
};
