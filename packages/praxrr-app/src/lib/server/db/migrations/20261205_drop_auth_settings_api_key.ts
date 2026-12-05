import type { Migration } from '../migrations.ts';

/**
 * Migration 20261205: Drop the deprecated `auth_settings.api_key` column.
 *
 * Migration 20261021 moved Praxrr's own API key into hashed `api_tokens` rows and cleared
 * `auth_settings.api_key` to NULL; nothing has read or written the column since. The runner
 * applies migrations one at a time (each `afterUp` finishes before the next `up`), so on an
 * upgrade straight from a pre-20261021 database the legacy key is converted and cleared before
 * this drop runs.
 *
 * `down` re-adds an empty nullable column only. The old plaintext key cannot be restored: it was
 * cleared by 20261021 and only its hash survives in `api_tokens`.
 */
export const migration: Migration = {
  version: 20261205,
  name: 'Drop auth_settings.api_key',

  up: `
		ALTER TABLE auth_settings DROP COLUMN api_key;
	`,

  down: `
		ALTER TABLE auth_settings ADD COLUMN api_key TEXT;
	`,
};
