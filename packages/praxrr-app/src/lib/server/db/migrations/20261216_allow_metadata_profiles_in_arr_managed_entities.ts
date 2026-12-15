import type { Migration } from '../migrations.ts';

/**
 * Migration 20261216: Let the ownership ledger hold Lidarr metadata profiles.
 *
 * SQLite cannot alter a CHECK, so the table is rebuilt and every row is copied. Nothing
 * FK-references `arr_managed_entities`, so create/copy/drop/rename is safe inside the migration
 * transaction. The new CHECK ties each entity type to its own section.
 *
 * `down` restores the old CHECKs, which cannot hold metadata profile rows, so those are dropped.
 */
export const migration: Migration = {
  version: 20261216,
  name: 'Allow metadata profiles in arr_managed_entities',

  up: `
		CREATE TABLE arr_managed_entities_new (
			instance_id INTEGER NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE,
			section TEXT NOT NULL,
			entity_type TEXT NOT NULL,
			remote_id INTEGER NOT NULL CHECK (remote_id > 0),
			arr_name TEXT NOT NULL,
			pcd_name TEXT NOT NULL,
			database_id INTEGER NOT NULL CHECK (database_id > 0),
			source_kind TEXT NOT NULL CHECK (source_kind IN ('pcd', 'trash')),
			first_synced_at TEXT NOT NULL,
			last_synced_at TEXT NOT NULL,
			PRIMARY KEY (instance_id, entity_type, remote_id),
			CHECK (
				(section = 'qualityProfiles' AND entity_type IN ('customFormat', 'qualityProfile'))
				OR (section = 'metadataProfiles' AND entity_type = 'metadataProfile')
			)
		);

		INSERT INTO arr_managed_entities_new (
			instance_id, section, entity_type, remote_id, arr_name, pcd_name,
			database_id, source_kind, first_synced_at, last_synced_at
		)
		SELECT
			instance_id, section, entity_type, remote_id, arr_name, pcd_name,
			database_id, source_kind, first_synced_at, last_synced_at
		FROM arr_managed_entities;

		DROP TABLE arr_managed_entities;
		ALTER TABLE arr_managed_entities_new RENAME TO arr_managed_entities;
	`,

  down: `
		CREATE TABLE arr_managed_entities_old (
			instance_id INTEGER NOT NULL REFERENCES arr_instances(id) ON DELETE CASCADE,
			section TEXT NOT NULL CHECK (section = 'qualityProfiles'),
			entity_type TEXT NOT NULL CHECK (entity_type IN ('customFormat', 'qualityProfile')),
			remote_id INTEGER NOT NULL CHECK (remote_id > 0),
			arr_name TEXT NOT NULL,
			pcd_name TEXT NOT NULL,
			database_id INTEGER NOT NULL CHECK (database_id > 0),
			source_kind TEXT NOT NULL CHECK (source_kind IN ('pcd', 'trash')),
			first_synced_at TEXT NOT NULL,
			last_synced_at TEXT NOT NULL,
			PRIMARY KEY (instance_id, entity_type, remote_id)
		);

		INSERT INTO arr_managed_entities_old (
			instance_id, section, entity_type, remote_id, arr_name, pcd_name,
			database_id, source_kind, first_synced_at, last_synced_at
		)
		SELECT
			instance_id, section, entity_type, remote_id, arr_name, pcd_name,
			database_id, source_kind, first_synced_at, last_synced_at
		FROM arr_managed_entities
		WHERE section = 'qualityProfiles';

		DROP TABLE arr_managed_entities;
		ALTER TABLE arr_managed_entities_old RENAME TO arr_managed_entities;
	`,
};
