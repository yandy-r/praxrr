import type { Migration } from '../migrations.ts';

/**
 * Migration 20261212: Create arr_trash_guide_namespace_high_water table.
 *
 * Rows in `arr_trash_guide_namespaces` for deleted TRaSH sources may now be pruned once a cleanup
 * scan confirms no Arr CF/QP on the instance still carries their suffix. Allocation is `MAX + 1`
 * per instance, so pruning the highest row would hand its index to the next source. This table
 * records, per instance, the highest index ever pruned; allocation starts above it, so a removed
 * index is never reused.
 *
 * Purely additive: no existing rows change. An instance with no pruned rows has no row here.
 */
export const migration: Migration = {
  version: 20261212,
  name: 'Create arr_trash_guide_namespace_high_water table',

  up: `
		CREATE TABLE IF NOT EXISTS arr_trash_guide_namespace_high_water (
			instance_id INTEGER PRIMARY KEY,
			max_index   INTEGER NOT NULL CHECK (max_index >= 1),
			updated_at  DATETIME DEFAULT CURRENT_TIMESTAMP,
			FOREIGN KEY (instance_id) REFERENCES arr_instances(id) ON DELETE CASCADE
		);
	`,

  down: `DROP TABLE IF EXISTS arr_trash_guide_namespace_high_water;`,
};
