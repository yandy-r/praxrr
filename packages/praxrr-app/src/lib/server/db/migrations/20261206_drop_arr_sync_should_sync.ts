import type { Migration } from '../migrations.ts';

/**
 * Migration 20261206: Drop the deprecated `should_sync` flag from the four Arr sync config tables.
 *
 * `sync_status` (migration 034) replaced the flag for queueing. Its last job was letting a reviewed
 * sync claim remember an ordinary trigger raised while it held a row; that is now tracked on the
 * in-memory claim record (`rerunRequested`), which matches the claim's own lifetime: a restart
 * drops every claim and startup recovery turns `in_progress` rows back into `pending`.
 *
 * Before this migration, nothing read the flag outside a live reviewed claim; ordinary sync
 * scheduling reads only `sync_status`, so dropping it changes no queued work. The data dropped is a
 * 0/1 value per instance row. `trash_guide_sync_config.should_sync` is a separate, live column and
 * is untouched.
 *
 * `down` re-adds the column with its original definition; every row comes back as 0.
 */
export const migration: Migration = {
  version: 20261206,
  name: 'Drop arr sync should_sync flags',

  up: `
		ALTER TABLE arr_sync_quality_profiles_config DROP COLUMN should_sync;
		ALTER TABLE arr_sync_delay_profiles_config DROP COLUMN should_sync;
		ALTER TABLE arr_sync_metadata_profiles_config DROP COLUMN should_sync;
		ALTER TABLE arr_sync_media_management DROP COLUMN should_sync;
	`,

  down: `
		ALTER TABLE arr_sync_media_management ADD COLUMN should_sync INTEGER NOT NULL DEFAULT 0;
		ALTER TABLE arr_sync_metadata_profiles_config ADD COLUMN should_sync INTEGER NOT NULL DEFAULT 0;
		ALTER TABLE arr_sync_delay_profiles_config ADD COLUMN should_sync INTEGER NOT NULL DEFAULT 0;
		ALTER TABLE arr_sync_quality_profiles_config ADD COLUMN should_sync INTEGER NOT NULL DEFAULT 0;
	`,
};
